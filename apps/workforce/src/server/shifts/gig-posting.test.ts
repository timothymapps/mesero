// T1505 "Publicar como gig" on real Postgres: an open schedule shift becomes the gig's shift (same id, no second shift),
// can then be booked by the existing saga, goes back to SCHEDULE when the posting is cancelled, and refuses staffed,
// cancelled, started, beyond-horizon and other-tenant shifts. A GIG shift is not assignable from the team.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../test/workforce-test-db';
import { InMemoryCalendar } from './calendar';
import { WorkforceError } from './errors';
import { postShiftAsGig, unpostGigShift } from './gig-posting';
import { assignShift, bookGigShift, createShift, type Actor, type ShiftDeps } from './service';

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const POS = '00000000-0000-4000-8000-0000000000c1';
const STAFF = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const OWNER: Actor = { userId: '00000000-0000-4000-8000-0000000000d1', tenantId: R };
const WORKER = '00000000-0000-4000-8000-0000000000e9';
const NOW = new Date('2026-12-05T12:00:00.000Z');
const START = '2027-01-09T21:00:00.000Z';
const END = '2027-01-10T03:00:00.000Z';

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (e instanceof WorkforceError) return e.code;
    throw e;
  }
}

run('postShiftAsGig / unpostGigShift (real Postgres)', () => {
  let t: WorkforceTestDb;
  let deps: ShiftDeps;

  const open = async (extra: Record<string, unknown> = {}) =>
    (await createShift(deps, OWNER, { restaurantId: R, positionId: POS, startAt: START, endAt: END, ...extra })).body;
  const count = async () => (await t.query('SELECT count(*)::int AS n FROM shift')).rows[0].n as number;

  beforeAll(async () => {
    t = await createWorkforceTestDb();
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'BUSSER', 'Ayudante de mesa')`, [POS, R]);
    await t.query(
      `INSERT INTO staff_ref (membership_id, user_id, restaurant_id, display_name, status, engagement, updated_at)
       VALUES ($1, $2, $3, 'Andrés P.', 'ACTIVE', 'PERMANENT', now())`,
      [STAFF.staffId, STAFF.userId, R],
    );
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query(`DELETE FROM shift; DELETE FROM staff_ref WHERE status = 'BOOKING'; DELETE FROM outbox_event; DELETE FROM idempotency_key`);
    deps = { prisma: t.prisma, calendar: new InMemoryCalendar() };
  });

  it('E43: the open shift itself becomes the gig shift (same id, position and times; no second shift) and can be booked', async () => {
    const s = await open();
    const res = await postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, NOW);
    expect(res.body).toMatchObject({ id: s.id, source: 'GIG', hourlyRateCents: 1500, positionCode: 'BUSSER', startAt: START, endAt: END, staffId: null });
    expect(await count()).toBe(1);
    const ev = await t.query(`SELECT type FROM outbox_event WHERE aggregate_id = $1 ORDER BY seq`, [s.id]);
    expect(ev.rows.map((r) => r.type)).toEqual(['workforce.shift.changed', 'workforce.shift.changed']);
    const booked = await bookGigShift(deps, { userId: WORKER, tenantId: R }, s.id, { userId: WORKER, displayName: 'Diego V.' }, randomUUID());
    expect(booked.body).toMatchObject({ id: s.id, status: 'ASSIGNED', userId: WORKER });
    expect(await count()).toBe(1);
  });

  it('a retry on the already-posted shift answers 200 and keeps the rate in step', async () => {
    const s = await open();
    await postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, NOW);
    const same = await postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, NOW);
    expect(same.body.version).toBe(2);
    const changed = await postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1700 }, NOW);
    expect(changed.body).toMatchObject({ hourlyRateCents: 1700, version: 3 });
  });

  it('refuses a staffed, cancelled, started or beyond-horizon shift, and another tenant (404)', async () => {
    const staffed = await open({ staffId: STAFF.staffId });
    expect(await code(postShiftAsGig(deps, OWNER, staffed.id, { hourlyRateCents: 1500 }, NOW))).toBe('CONFLICT');
    const s = await open({ startAt: '2027-01-11T21:00:00.000Z', endAt: '2027-01-12T03:00:00.000Z' });
    expect(await code(postShiftAsGig(deps, { userId: OWNER.userId, tenantId: R2 }, s.id, { hourlyRateCents: 1500 }, NOW))).toBe('NOT_FOUND');
    expect(await code(postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, new Date('2027-01-11T22:00:00.000Z')))).toBe('UNPROCESSABLE');
    expect(await code(postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, new Date('2026-09-01T12:00:00.000Z')))).toBe('BEYOND_HORIZON');
    expect(await code(postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 0 }, NOW))).toBe('VALIDATION');
    await t.query(`UPDATE shift SET status = 'CANCELLED' WHERE id = $1`, [s.id]);
    expect(await code(postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, NOW))).toBe('CONFLICT');
    const row = (await t.query('SELECT source FROM shift WHERE id = $1', [s.id])).rows[0];
    expect(row).toEqual({ source: 'SCHEDULE' });
  });

  it('a posted shift is not assignable from the team (409) until unposted', async () => {
    const s = await open();
    const posted = (await postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, NOW)).body;
    expect(await code(assignShift(deps, OWNER, s.id, { version: posted.version, staffId: STAFF.staffId }))).toBe('CONFLICT');
    const back = (await unpostGigShift(deps, OWNER, s.id)).body;
    expect(back).toMatchObject({ source: 'SCHEDULE', hourlyRateCents: null, staffId: null });
    const assigned = await assignShift(deps, OWNER, s.id, { version: back.version, staffId: STAFF.staffId });
    expect(assigned.body.staffId).toBe(STAFF.staffId);
  });

  it('unpost: SCHEDULE or CANCELLED is a no-op 200; a booked gig is 409; another tenant is 404', async () => {
    const s = await open();
    expect((await unpostGigShift(deps, OWNER, s.id)).body.version).toBe(1);
    await postShiftAsGig(deps, OWNER, s.id, { hourlyRateCents: 1500 }, NOW);
    expect(await code(unpostGigShift(deps, { userId: OWNER.userId, tenantId: R2 }, s.id))).toBe('NOT_FOUND');
    await bookGigShift(deps, { userId: WORKER, tenantId: R }, s.id, { userId: WORKER, displayName: 'Diego V.' }, randomUUID());
    expect(await code(unpostGigShift(deps, OWNER, s.id))).toBe('CONFLICT');
    const c = await open({ startAt: '2027-01-12T21:00:00.000Z', endAt: '2027-01-13T03:00:00.000Z' });
    await t.query(`UPDATE shift SET status = 'CANCELLED' WHERE id = $1`, [c.id]);
    expect((await unpostGigShift(deps, OWNER, c.id)).status).toBe(200);
  });
});
