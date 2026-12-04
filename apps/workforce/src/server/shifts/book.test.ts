// T609 Marketplace booking on real Postgres: GIG-only, open-only, BOOKING staff_ref (never ACTIVE, never listed,
// never assignable elsewhere), Calendar conflict → OCCUPIED, replay by key, a second booking of the same shift
// → CONFLICT, commit failure reverts.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../test/workforce-test-db';
import { listStaff } from '../staff/queries';
import { InMemoryCalendar } from './calendar';
import { WorkforceError } from './errors';
import { assignShift, bookGigShift, bookingStaffId, createShift, type Actor, type ShiftDeps } from './service';

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const OWNER: Actor = { userId: '00000000-0000-4000-8000-0000000000d1', tenantId: R };
const WORKER = '00000000-0000-4000-8000-0000000000e9';
const OTHER_WORKER = '00000000-0000-4000-8000-0000000000e8';
const MP: Actor = { userId: WORKER, tenantId: R };
const START = '2027-02-01T22:00:00.000Z';
const END = '2027-02-02T03:00:00.000Z';

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (e instanceof WorkforceError) return e.code;
    throw e;
  }
}

run('bookGigShift (real Postgres)', () => {
  let t: WorkforceTestDb;
  let calendar: InMemoryCalendar;
  let deps: ShiftDeps;

  const gig = async (extra: Record<string, unknown> = {}) =>
    (
      await createShift(deps, OWNER, { restaurantId: R, positionId: POS, startAt: START, endAt: END, source: 'GIG', hourlyRateCents: 1500, ...extra })
    ).body;

  beforeAll(async () => {
    t = await createWorkforceTestDb();
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'SERVER', 'Mesero')`, [POS, R]);
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM shift; DELETE FROM staff_ref; DELETE FROM outbox_event; DELETE FROM idempotency_key');
    calendar = new InMemoryCalendar();
    deps = { prisma: t.prisma, calendar };
  });

  it('books the worker: ASSIGNED, BOOKING staff_ref, reservation committed, shift.assigned event', async () => {
    const s = await gig();
    const res = await bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, randomUUID());
    expect(res.body).toMatchObject({ status: 'ASSIGNED', userId: WORKER, staffName: 'Ana R.', staffId: bookingStaffId(R, WORKER) });
    const ref = (await t.query('SELECT status, engagement FROM staff_ref WHERE user_id = $1', [WORKER])).rows[0];
    expect(ref).toEqual({ status: 'BOOKING', engagement: 'GIG' });
    expect([...calendar.blocks.values()].filter((b) => b.shiftId === s.id)).toHaveLength(1);
    expect((await t.query(`SELECT count(*)::int AS n FROM outbox_event WHERE type = 'workforce.shift.assigned'`)).rows[0]).toEqual({ n: 1 });
  });

  it('a replay with the same key returns the stored result without a second reservation', async () => {
    const s = await gig();
    const key = randomUUID();
    await bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, key);
    const again = await bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, key);
    expect(again.replayed).toBe(true);
    expect(calendar.blocks.size).toBe(1);
  });

  it('a second booking of the same shift is CONFLICT; a busy worker is OCCUPIED', async () => {
    const s = await gig();
    await bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, randomUUID());
    expect(await code(bookGigShift(deps, { userId: OTHER_WORKER, tenantId: R }, s.id, { userId: OTHER_WORKER, displayName: 'Beto M.' }, randomUUID()))).toBe('CONFLICT');
    // The worker is busy at that time elsewhere (another restaurant's shift in Calendar).
    await calendar.reserve({ userId: OTHER_WORKER, restaurantId: randomUUID(), startAt: new Date(START), endAt: new Date(END) }, randomUUID());
    const s2 = await gig();
    expect(await code(bookGigShift(deps, { userId: OTHER_WORKER, tenantId: R }, s2.id, { userId: OTHER_WORKER, displayName: 'Beto M.' }, randomUUID()))).toBe('OCCUPIED');
    expect((await t.query('SELECT staff_id FROM shift WHERE id = $1', [s2.id])).rows[0]).toEqual({ staff_id: null });
  });

  it('refuses non-GIG, cancelled, other-tenant shifts and a missing key', async () => {
    const plain = (await createShift(deps, OWNER, { restaurantId: R, positionId: POS, startAt: START, endAt: END })).body;
    expect(await code(bookGigShift(deps, MP, plain.id, { userId: WORKER, displayName: 'Ana R.' }, randomUUID()))).toBe('UNPROCESSABLE');
    const s = await gig();
    expect(await code(bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, undefined))).toBe('VALIDATION');
    expect(await code(bookGigShift(deps, { userId: WORKER, tenantId: randomUUID() }, s.id, { userId: WORKER, displayName: 'A' }, randomUUID()))).toBe('NOT_FOUND');
    await t.query(`UPDATE shift SET status = 'CANCELLED' WHERE id = $1`, [s.id]);
    expect(await code(bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, randomUUID()))).toBe('CONFLICT');
  });

  it('the BOOKING ref is not staff: not listed, not assignable to another shift', async () => {
    const s = await gig();
    await bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, randomUUID());
    expect((await listStaff(t.prisma, OWNER, { restaurantId: R })).items).toEqual([]);
    const other = (await createShift(deps, OWNER, { restaurantId: R, positionId: POS, startAt: '2027-02-05T22:00:00.000Z', endAt: '2027-02-06T03:00:00.000Z' })).body;
    expect(await code(assignShift(deps, OWNER, other.id, { version: other.version, staffId: bookingStaffId(R, WORKER) }))).toBe('UNPROCESSABLE');
    expect(await code(assignShift(deps, OWNER, other.id, { version: other.version, userId: WORKER }))).toBe('UNPROCESSABLE');
  });

  it('a Calendar commit failure reverts the booking and answers UNAVAILABLE', async () => {
    const s = await gig();
    calendar.failNextCommit = 2;
    expect(await code(bookGigShift(deps, MP, s.id, { userId: WORKER, displayName: 'Ana R.' }, randomUUID()))).toBe('UNAVAILABLE');
    expect((await t.query('SELECT staff_id, status FROM shift WHERE id = $1', [s.id])).rows[0]).toEqual({ staff_id: null, status: 'DRAFT' });
  });
});
