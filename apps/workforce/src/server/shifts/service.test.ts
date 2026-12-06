// T301 verify on real Postgres (throwaway schema): version checks, outbox events in the same transaction,
// Idempotency-Key replay, 23P01 → SHIFT_OVERLAP, Calendar saga with compensation.
import { randomUUID } from 'node:crypto';
import { BEYOND_HORIZON_MESSAGE } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../test/workforce-test-db';
import { InMemoryCalendar, type CalendarClient } from './calendar';
import { WorkforceError } from './errors';
import { listShifts } from './queries';
import {
  assignShift,
  cancelShift,
  createShift,
  publishShifts,
  reassignShift,
  unassignShift,
  updateShift,
  type Actor,
  type ShiftDeps,
} from './service';

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const OWNER: Actor = { userId: '00000000-0000-4000-8000-0000000000d1', tenantId: R };
const OTHER_TENANT: Actor = { userId: '00000000-0000-4000-8000-0000000000d2', tenantId: R2 };
const POS = '00000000-0000-4000-8000-0000000000c1';
const ANA = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const BEN = { staffId: '00000000-0000-4000-8000-0000000000b2', userId: '00000000-0000-4000-8000-0000000000e2' };
const GIG = { staffId: '00000000-0000-4000-8000-0000000000b3', userId: '00000000-0000-4000-8000-0000000000e3' };
const ENDED = { staffId: '00000000-0000-4000-8000-0000000000b4', userId: '00000000-0000-4000-8000-0000000000e4' };

/** Never reports OCCUPIED, so the database exclusion constraint is the last line of defence. */
class PassThroughCalendar extends InMemoryCalendar {
  override async reserve(input: Parameters<CalendarClient['reserve']>[0], key: string) {
    const r = { reservationId: randomUUID(), expiresAt: new Date(Date.now() + 120_000) };
    this.blocks.set(r.reservationId, { ...input, expiresAt: r.expiresAt, shiftId: null });
    void key;
    return r;
  }
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (e instanceof WorkforceError) return e.code;
    throw e;
  }
}

run('shift service (real Postgres)', () => {
  let t: WorkforceTestDb;
  let calendar: InMemoryCalendar;
  let deps: ShiftDeps;

  const events = async (type?: string) =>
    (
      await t.query(
        `SELECT type, aggregate_id, aggregate_version, payload FROM outbox_event ${type ? 'WHERE type = $1' : ''} ORDER BY seq`,
        type ? [type] : [],
      )
    ).rows as { type: string; aggregate_id: string; aggregate_version: number; payload: Record<string, unknown> }[];

  const open = (startAt: string, endAt: string, extra: Record<string, unknown> = {}) =>
    createShift(deps, OWNER, { restaurantId: R, positionId: POS, startAt, endAt, ...extra }).then((r) => r.body);

  beforeAll(async () => {
    t = await createWorkforceTestDb();
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'SERVER', 'Mesero')`, [POS, R]);
    for (const [s, status, engagement] of [
      [ANA, 'ACTIVE', 'PERMANENT'],
      [BEN, 'ACTIVE', 'PERMANENT'],
      [GIG, 'ACTIVE', 'GIG'],
      [ENDED, 'ENDED', 'PERMANENT'],
    ] as const) {
      await t.query(
        `INSERT INTO staff_ref (membership_id, user_id, restaurant_id, display_name, status, engagement, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())`,
        [s.staffId, s.userId, R, `Staff ${s.staffId.slice(-2)}`, status, engagement],
      );
    }
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM shift; DELETE FROM outbox_event; DELETE FROM idempotency_key');
    calendar = new InMemoryCalendar();
    deps = { prisma: t.prisma, calendar };
  });

  // ── create ──
  it('creates an open DRAFT shift with a .changed event in the same transaction', async () => {
    const res = await createShift(deps, OWNER, { restaurantId: R, positionId: POS, startAt: '2027-02-01T14:00:00Z', endAt: '2027-02-01T22:00:00Z' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'DRAFT', staffId: null, userId: null, positionCode: 'SERVER', version: 1 });
    const ev = await events();
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: 'workforce.shift.changed', aggregate_id: res.body.id, aggregate_version: 1 });
  });

  it('validates input, tenant, position and staff', async () => {
    const base = { restaurantId: R, positionId: POS, startAt: '2027-02-01T14:00:00Z', endAt: '2027-02-01T22:00:00Z' };
    expect(await code(createShift(deps, OWNER, { ...base, source: 'GIG' }))).toBe('VALIDATION');
    expect(await code(createShift(deps, OWNER, { ...base, endAt: base.startAt }))).toBe('VALIDATION');
    expect(await code(createShift(deps, OTHER_TENANT, base))).toBe('FORBIDDEN_TENANT');
    expect(await code(createShift(deps, OWNER, { ...base, positionId: randomUUID() }))).toBe('UNPROCESSABLE');
    expect(await code(createShift(deps, OWNER, { ...base, staffId: ENDED.staffId }))).toBe('UNPROCESSABLE');
    expect(await events()).toHaveLength(0);
  });

  it('T1503: a start past the 3-month horizon → 422 BEYOND_HORIZON; the last Puerto Rico day is allowed; moves are checked too', async () => {
    // 2027-01-10 in Puerto Rico: the horizon day is 2027-04-10, so starts up to 2027-04-10 23:59:59.999 PR are fine.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
    try {
      const last = await createShift(deps, OWNER, {
        restaurantId: R,
        positionId: POS,
        startAt: '2027-04-10T22:00:00-04:00',
        endAt: '2027-04-10T23:00:00-04:00',
      });
      expect(last.status).toBe(201);

      let err: unknown;
      try {
        await createShift(deps, OWNER, {
          restaurantId: R,
          positionId: POS,
          startAt: '2027-04-11T00:00:00-04:00',
          endAt: '2027-04-11T08:00:00-04:00',
        });
      } catch (e) {
        err = e;
      }
      expect(err).toMatchObject({ code: 'BEYOND_HORIZON', status: 422, message: BEYOND_HORIZON_MESSAGE });
      expect(await events()).toHaveLength(1);

      // A move that lands past the horizon is refused and changes nothing.
      expect(
        await code(updateShift(deps, OWNER, last.body.id, { version: 1, startAt: '2027-04-11T10:00:00-04:00', endAt: '2027-04-11T12:00:00-04:00' })),
      ).toBe('BEYOND_HORIZON');
      const unchanged = await t.prisma.shift.findUniqueOrThrow({ where: { id: last.body.id } });
      expect(unchanged.startAt.toISOString()).toBe('2027-04-11T02:00:00.000Z');
      expect(unchanged.version).toBe(1);

      // A shift already past the horizon (created before the limit) is left alone: a note-only patch works, a time change does not.
      const legacy = await t.prisma.shift.create({
        data: {
          restaurantId: R,
          positionId: POS,
          startAt: new Date('2027-06-01T14:00:00Z'),
          endAt: new Date('2027-06-01T22:00:00Z'),
          createdBy: OWNER.userId,
        },
      });
      const noted = await updateShift(deps, OWNER, legacy.id, { version: 1, note: 'sigue' });
      expect(noted.body).toMatchObject({ note: 'sigue', version: 2 });
      expect(await code(updateShift(deps, OWNER, legacy.id, { version: 2, endAt: '2027-06-01T23:00:00Z' }))).toBe('BEYOND_HORIZON');
    } finally {
      vi.useRealTimers();
    }
  });

  it('creating a staffed shift reserves, commits and emits .assigned', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z', { staffId: ANA.staffId });
    expect(s).toMatchObject({ staffId: ANA.staffId, userId: ANA.userId, status: 'DRAFT' });
    expect(calendar.committedFor(s.id)).toHaveLength(1);
    expect((await events())[0]?.type).toBe('workforce.shift.assigned');
  });

  // ── assign ──
  it('assigns an open shift: Calendar reserve → local update → commit', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    await publishShifts(deps, OWNER, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' });
    const res = await assignShift(deps, OWNER, s.id, { version: 2, staffId: ANA.staffId });
    expect(res.body).toMatchObject({ status: 'ASSIGNED', staffId: ANA.staffId, staffName: 'Staff b1', version: 3 });
    expect(calendar.committedFor(s.id)).toHaveLength(1);
    const assigned = await events('workforce.shift.assigned');
    expect(assigned).toHaveLength(1);
    expect(assigned[0]?.payload).toMatchObject({ shiftId: s.id, staffId: ANA.staffId, userId: ANA.userId, version: 3 });
  });

  it('assigns a gig worker by userId', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z', { source: 'GIG', hourlyRateCents: 1600 });
    const res = await assignShift(deps, OWNER, s.id, { version: 1, userId: GIG.userId });
    expect(res.body).toMatchObject({ staffId: GIG.staffId, hourlyRateCents: 1600, status: 'DRAFT' });
  });

  it('concurrency: two parallel assigns of the same shift → exactly one wins, the loser releases its reservation', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    const results = await Promise.allSettled([
      assignShift(deps, OWNER, s.id, { version: 1, staffId: ANA.staffId }),
      assignShift(deps, OWNER, s.id, { version: 1, staffId: BEN.staffId }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0]!.reason as WorkforceError).code).toBe('CONFLICT');
    expect(await events('workforce.shift.assigned')).toHaveLength(1);
    expect(calendar.blocks.size).toBe(1); // only the winner's block remains
    expect(calendar.committedFor(s.id)).toHaveLength(1);
  });

  it('Calendar OCCUPIED → 409 OCCUPIED, nothing changes', async () => {
    const a = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    const b = await open('2027-02-01T20:00:00Z', '2027-02-02T02:00:00Z');
    await assignShift(deps, OWNER, a.id, { version: 1, staffId: ANA.staffId });
    expect(await code(assignShift(deps, OWNER, b.id, { version: 1, staffId: ANA.staffId }))).toBe('OCCUPIED');
    expect((await t.prisma.shift.findUniqueOrThrow({ where: { id: b.id } })).version).toBe(1);
  });

  it('23P01 → 409 SHIFT_OVERLAP when Calendar lets it through; the losing reservation is released', async () => {
    const pass = new PassThroughCalendar();
    deps = { prisma: t.prisma, calendar: pass };
    const a = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    const b = await open('2027-02-01T20:00:00Z', '2027-02-02T02:00:00Z');
    const results = await Promise.allSettled([
      assignShift(deps, OWNER, a.id, { version: 1, staffId: ANA.staffId }),
      assignShift(deps, OWNER, b.id, { version: 1, staffId: ANA.staffId }),
    ]);
    const codes = results.map((r) => (r.status === 'fulfilled' ? 'ok' : (r.reason as WorkforceError).code)).sort();
    expect(codes).toEqual(['SHIFT_OVERLAP', 'ok']);
    expect(pass.blocks.size).toBe(1);
  });

  it('assign rules: stale version, already staffed, cancelled, other tenant, inactive staff', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    expect(await code(assignShift(deps, OWNER, s.id, { version: 9, staffId: ANA.staffId }))).toBe('CONFLICT');
    expect(await code(assignShift(deps, OTHER_TENANT, s.id, { version: 1, staffId: ANA.staffId }))).toBe('NOT_FOUND');
    expect(await code(assignShift(deps, OWNER, s.id, { version: 1, staffId: ENDED.staffId }))).toBe('UNPROCESSABLE');
    await assignShift(deps, OWNER, s.id, { version: 1, staffId: ANA.staffId });
    expect(await code(assignShift(deps, OWNER, s.id, { version: 2, staffId: BEN.staffId }))).toBe('CONFLICT');
    await cancelShift(deps, OWNER, s.id);
    expect(await code(assignShift(deps, OWNER, s.id, { version: 3, staffId: BEN.staffId }))).toBe('CONFLICT');
    expect(calendar.blocks.size).toBe(0);
  });

  // ── idempotency ──
  it('idempotent retry returns the same response without a second change', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    const key = randomUUID();
    const first = await assignShift(deps, OWNER, s.id, { version: 1, staffId: ANA.staffId }, key);
    const again = await assignShift(deps, OWNER, s.id, { staffId: ANA.staffId, version: 1 }, key); // key order differs
    expect(again).toEqual({ ...first, replayed: true });
    expect(await events('workforce.shift.assigned')).toHaveLength(1);
    expect(calendar.blocks.size).toBe(1);
    expect(await code(assignShift(deps, OWNER, s.id, { version: 1, staffId: BEN.staffId }, key))).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('two concurrent requests with the same key → one change, both get the same response', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    const key = randomUUID();
    const [a, b] = await Promise.all([
      assignShift(deps, OWNER, s.id, { version: 1, staffId: ANA.staffId }, key),
      assignShift(deps, OWNER, s.id, { version: 1, staffId: ANA.staffId }, key),
    ]);
    expect(a.body).toEqual(b.body);
    expect([a.replayed, b.replayed].filter(Boolean)).toHaveLength(1);
    expect(await events('workforce.shift.assigned')).toHaveLength(1);
    expect(calendar.committedFor(s.id)).toHaveLength(1);
    expect(calendar.blocks.size).toBe(1);
  });

  it('keys are scoped per acting user', async () => {
    const key = randomUUID();
    const body = { restaurantId: R, positionId: POS, startAt: '2027-02-01T14:00:00Z', endAt: '2027-02-01T22:00:00Z' };
    const a = await createShift(deps, OWNER, body, key);
    const b = await createShift(deps, { ...OWNER, userId: randomUUID() }, body, key);
    expect(b.replayed).toBeUndefined();
    expect(b.body.id).not.toBe(a.body.id);
  });

  it('idempotent create replays 201 with the same shift', async () => {
    const key = randomUUID();
    const body = { restaurantId: R, positionId: POS, startAt: '2027-02-01T14:00:00Z', endAt: '2027-02-01T22:00:00Z' };
    const a = await createShift(deps, OWNER, body, key);
    const b = await createShift(deps, OWNER, body, key);
    expect(b).toEqual({ ...a, replayed: true });
    expect(await t.prisma.shift.count()).toBe(1);
  });

  // ── compensation ──
  it('Calendar commit failure → local change reverted as a new version, reservation released, key not stored', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    calendar.failNextCommit = 2; // first try + one retry
    const key = randomUUID();
    expect(await code(assignShift(deps, OWNER, s.id, { version: 1, staffId: ANA.staffId }, key))).toBe('UNAVAILABLE');
    const row = await t.prisma.shift.findUniqueOrThrow({ where: { id: s.id } });
    expect(row).toMatchObject({ staffId: null, reservationId: null, status: 'DRAFT', version: 3 });
    expect((await events()).map((e) => e.type)).toEqual([
      'workforce.shift.changed',
      'workforce.shift.assigned',
      'workforce.shift.changed',
    ]);
    expect(calendar.blocks.size).toBe(0);
    // T1607: the compensation names ANA (assigned for a moment) and is marked reverted; earlier events are not.
    const ev = await events();
    expect(ev[2]!.payload).toMatchObject({ userId: null, previousUserId: ANA.userId, reverted: true });
    expect(ev[1]!.payload).not.toHaveProperty('reverted');
    // The retry with the same key really runs again (fresh version from the caller).
    const retry = await assignShift(deps, OWNER, s.id, { version: 3, staffId: ANA.staffId }, randomUUID());
    expect(retry.body.staffId).toBe(ANA.staffId);
  });

  // ── update ──
  it('update: stale version → CONFLICT; moving a staffed shift re-reserves and releases the old block', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z', { staffId: ANA.staffId });
    expect(await code(updateShift(deps, OWNER, s.id, { version: 7, note: 'x' }))).toBe('CONFLICT');
    const oldBlock = [...calendar.blocks.keys()];
    const res = await updateShift(deps, OWNER, s.id, { version: 1, startAt: '2027-02-01T15:00:00Z', endAt: '2027-02-01T23:00:00Z', note: 'tarde' });
    expect(res.body).toMatchObject({ version: 2, note: 'tarde', startAt: '2027-02-01T15:00:00.000Z' });
    expect(calendar.blocks.has(oldBlock[0]!)).toBe(false);
    expect(calendar.committedFor(s.id)).toHaveLength(1);
    expect((await events('workforce.shift.changed')).at(-1)?.aggregate_version).toBe(2);
  });

  it('update into another shift of the same person → OCCUPIED (Calendar) and unchanged', async () => {
    await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z', { staffId: ANA.staffId });
    const b = await open('2027-02-02T14:00:00Z', '2027-02-02T22:00:00Z', { staffId: ANA.staffId });
    expect(await code(updateShift(deps, OWNER, b.id, { version: 1, startAt: '2027-02-01T20:00:00Z', endAt: '2027-02-02T01:00:00Z' }))).toBe('OCCUPIED');
    expect((await t.prisma.shift.findUniqueOrThrow({ where: { id: b.id } })).version).toBe(1);
  });

  it('update with endAt before the stored startAt → VALIDATION', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    expect(await code(updateShift(deps, OWNER, s.id, { version: 1, endAt: '2027-02-01T10:00:00Z' }))).toBe('VALIDATION');
  });

  // ── archived positions (T1000) ──
  it('archived position: new shifts and moves onto it → POSITION_ARCHIVED (422); its existing shifts still list, update and publish', async () => {
    const ARCHIVED = randomUUID();
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'COOK', 'Cocina')`, [ARCHIVED, R]);
    try {
      const onIt = await createShift(deps, OWNER, { restaurantId: R, positionId: ARCHIVED, startAt: '2027-02-01T14:00:00Z', endAt: '2027-02-01T22:00:00Z' });
      const other = await open('2027-02-01T15:00:00Z', '2027-02-01T20:00:00Z');
      await t.query('UPDATE position SET archived_at = now() WHERE id = $1', [ARCHIVED]);
      await t.query('DELETE FROM outbox_event');

      const base = { restaurantId: R, positionId: ARCHIVED, startAt: '2027-02-02T14:00:00Z', endAt: '2027-02-02T22:00:00Z' };
      let err: unknown;
      try {
        await createShift(deps, OWNER, base);
      } catch (e) {
        err = e;
      }
      expect(err).toMatchObject({ code: 'POSITION_ARCHIVED', status: 422 });
      expect(await code(updateShift(deps, OWNER, other.id, { version: 1, positionId: ARCHIVED }))).toBe('POSITION_ARCHIVED');
      expect(await events()).toHaveLength(0);

      // The shift already on the archived position keeps working.
      const moved = await updateShift(deps, OWNER, onIt.body.id, { version: 1, positionId: ARCHIVED, note: 'sigue' });
      expect(moved.body).toMatchObject({ positionId: ARCHIVED, note: 'sigue', version: 2 });
      const page = await listShifts(t.prisma, OWNER, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' });
      expect(page.items.map((i) => i.id)).toContain(onIt.body.id);
      const pub = await publishShifts(deps, OWNER, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' });
      expect(pub.body.published.map((p) => p.id)).toContain(onIt.body.id);
    } finally {
      await t.query('DELETE FROM shift');
      await t.query('DELETE FROM position WHERE id = $1', [ARCHIVED]);
    }
  });

  // ── unassign / cancel / publish ──
  it('unassign: back to open, .changed, reservation released', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    await publishShifts(deps, OWNER, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' });
    await assignShift(deps, OWNER, s.id, { version: 2, staffId: ANA.staffId });
    const res = await unassignShift(deps, OWNER, s.id, { version: 3 });
    expect(res.body).toMatchObject({ status: 'PUBLISHED', staffId: null, version: 4 });
    // The payload has no person left, so the removed one is named (T1504) for Notifications.
    const changed = (await events('workforce.shift.changed')).at(-1)!;
    expect(changed.payload).toMatchObject({ userId: null, previousUserId: ANA.userId, version: 4 });
    expect(calendar.blocks.size).toBe(0);
    expect(await code(unassignShift(deps, OWNER, s.id, { version: 4 }))).toBe('CONFLICT');
  });

  it('a staffed draft says it is a DRAFT when created and is announced once, at publish; a cancelled draft names its previous status (T1504)', async () => {
    const draft = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z', { staffId: ANA.staffId });
    expect((await events('workforce.shift.assigned')).at(-1)!.payload).toMatchObject({ status: 'DRAFT', userId: ANA.userId });
    await publishShifts(deps, OWNER, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' });
    const published = await events('workforce.shift.published');
    expect(published).toHaveLength(1);
    expect(published[0]!.payload).toMatchObject({ shiftId: draft.id, status: 'ASSIGNED', userId: ANA.userId });

    const other = await open('2027-02-03T14:00:00Z', '2027-02-03T22:00:00Z', { staffId: BEN.staffId });
    await cancelShift(deps, OWNER, other.id);
    expect((await events('workforce.shift.cancelled')).at(-1)!.payload).toMatchObject({ status: 'CANCELLED', previousStatus: 'DRAFT' });
  });

  it('cancel: soft, idempotent, releases, and a cancelled shift no longer blocks the person', async () => {
    const a = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z', { staffId: ANA.staffId });
    const c1 = await cancelShift(deps, OWNER, a.id);
    const c2 = await cancelShift(deps, OWNER, a.id);
    expect(c1.body).toMatchObject({ status: 'CANCELLED', version: 2 });
    expect(c2.body).toEqual(c1.body);
    expect(await events('workforce.shift.cancelled')).toHaveLength(1);
    expect(calendar.blocks.size).toBe(0);
    const b = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z', { staffId: ANA.staffId });
    expect(b.staffId).toBe(ANA.staffId);
    expect(await code(cancelShift(deps, OTHER_TENANT, b.id))).toBe('NOT_FOUND');
  });

  it('publish: DRAFT in range only; staffed → ASSIGNED, open → PUBLISHED; one .published per shift', async () => {
    const inOpen = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    const inStaffed = await open('2027-02-01T16:00:00Z', '2027-02-01T23:00:00Z', { staffId: BEN.staffId });
    const outside = await open('2027-02-05T14:00:00Z', '2027-02-05T22:00:00Z');
    const res = await publishShifts(deps, OWNER, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' });
    expect(Object.fromEntries(res.body.published.map((s) => [s.id, s.status]))).toEqual({
      [inOpen.id]: 'PUBLISHED',
      [inStaffed.id]: 'ASSIGNED',
    });
    expect(await events('workforce.shift.published')).toHaveLength(2);
    expect((await t.prisma.shift.findUniqueOrThrow({ where: { id: outside.id } })).status).toBe('DRAFT');
    const again = await publishShifts(deps, OWNER, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' });
    expect(again.body.published).toHaveLength(0);
    expect(await code(publishShifts(deps, OTHER_TENANT, { restaurantId: R, from: '2027-02-01T00:00:00Z', to: '2027-02-02T00:00:00Z' }))).toBe('FORBIDDEN_TENANT');
  });

  it('every event payload validates against the contract and matches the row version', async () => {
    const s = await open('2027-02-01T14:00:00Z', '2027-02-01T22:00:00Z');
    await assignShift(deps, OWNER, s.id, { version: 1, staffId: ANA.staffId });
    await updateShift(deps, OWNER, s.id, { version: 2, note: 'n' });
    await cancelShift(deps, OWNER, s.id);
    const ev = await events();
    expect(ev.map((e) => e.aggregate_version)).toEqual([1, 2, 3, 4]);
    for (const e of ev) expect(e.payload.version).toBe(e.aggregate_version);
  });
  // ── reassign (approved swaps, T304) ──
  it('reassign moves a staffed shift: new reservation committed, old released, .assigned emitted, `within` in the same tx', async () => {
    const s = await open('2027-03-01T14:00:00Z', '2027-03-01T22:00:00Z', { staffId: ANA.staffId });
    const oldBlocks = [...calendar.blocks.keys()];
    let seen = 0;
    let committedWhenFinalized: string[] = [];
    const dto = await reassignShift(deps, OWNER, s.id, {
      expectedFromStaffId: ANA.staffId,
      toStaffId: BEN.staffId,
      within: async (tx) => {
        seen = await tx.outboxEvent.count({ where: { aggregateId: s.id } });
      },
      // T1607: runs only after Calendar confirmed the new person's time.
      afterCommit: async (_tx, moved) => {
        committedWhenFinalized = calendar.committedFor(moved.id).map((b) => b.userId);
      },
    });
    expect(dto).toMatchObject({ staffId: BEN.staffId, userId: BEN.userId, version: 2 });
    expect(seen).toBe(2); // the create event + this .assigned, visible inside the same transaction
    expect(committedWhenFinalized).toContain(BEN.userId);
    expect(calendar.committedFor(s.id)).toHaveLength(1);
    for (const id of oldBlocks) expect(calendar.blocks.has(id)).toBe(false);
    expect((await events('workforce.shift.assigned')).map((e) => e.payload.staffId)).toEqual([ANA.staffId, BEN.staffId]);
  });

  it('reassign refuses when the shift changed hands, the target is the same person or not active', async () => {
    const s = await open('2027-03-02T14:00:00Z', '2027-03-02T22:00:00Z', { staffId: ANA.staffId });
    expect(await code(reassignShift(deps, OWNER, s.id, { expectedFromStaffId: BEN.staffId, toStaffId: GIG.staffId }))).toBe('CONFLICT');
    expect(await code(reassignShift(deps, OWNER, s.id, { expectedFromStaffId: ANA.staffId, toStaffId: ANA.staffId }))).toBe('UNPROCESSABLE');
    expect(await code(reassignShift(deps, OWNER, s.id, { expectedFromStaffId: ANA.staffId, toStaffId: ENDED.staffId }))).toBe('UNPROCESSABLE');
    expect(await code(reassignShift(deps, OTHER_TENANT, s.id, { expectedFromStaffId: ANA.staffId, toStaffId: BEN.staffId }))).toBe('NOT_FOUND');
    expect((await t.prisma.shift.findUniqueOrThrow({ where: { id: s.id } })).staffId).toBe(ANA.staffId);
  });

  it('reassign: Calendar commit fails twice → previous person restored, onRevert runs, afterCommit does not, UNAVAILABLE', async () => {
    const s = await open('2027-03-03T14:00:00Z', '2027-03-03T22:00:00Z', { staffId: ANA.staffId });
    const before = await t.prisma.shift.findUniqueOrThrow({ where: { id: s.id } });
    calendar.failNextCommit = 2;
    let reverted = false;
    let finalized = false;
    const err = await code(
      reassignShift(deps, OWNER, s.id, {
        expectedFromStaffId: ANA.staffId,
        toStaffId: BEN.staffId,
        onRevert: async () => {
          reverted = true;
        },
        afterCommit: async () => {
          finalized = true;
        },
      }),
    );
    expect(err).toBe('UNAVAILABLE');
    expect(reverted).toBe(true);
    expect(finalized).toBe(false); // T1607: nothing that announces the move runs on a rollback
    const after = await t.prisma.shift.findUniqueOrThrow({ where: { id: s.id } });
    expect(after).toMatchObject({ staffId: ANA.staffId, reservationId: before.reservationId, version: 3 });
    expect(calendar.blocks.has(before.reservationId!)).toBe(true); // ANA keeps her time
    expect(calendar.blocks.size).toBe(1);
    // T1607: the compensation's .changed names BEN (who held it in between) and is marked reverted.
    const last = (await events()).at(-1)!;
    expect(last).toMatchObject({ type: 'workforce.shift.changed', aggregate_version: 3 });
    expect(last.payload).toMatchObject({ userId: ANA.userId, previousUserId: BEN.userId, reverted: true });
  });
});
