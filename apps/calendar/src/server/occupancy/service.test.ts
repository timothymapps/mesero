// T401 verify on real Postgres: concurrency (two restaurants, one OCCUPIED), expiry frees time, idempotent
// retry, imported busy blocks reservation, commit/replace/release semantics, check-many, purge.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CalendarError } from '../errors';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../../test/calendar-test-db';
import { checkMany, commit, expireReservations, release, reserve, type OccupancyDeps } from './service';

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;

const W = '00000000-0000-4000-8000-0000000000e1'; // worker
const W2 = '00000000-0000-4000-8000-0000000000e2';
const R_A = '00000000-0000-4000-8000-0000000000a1';
const R_B = '00000000-0000-4000-8000-0000000000a2';
const A = { tenantId: R_A };
const B = { tenantId: R_B };
const T0 = new Date('2027-03-01T12:00:00.000Z');

const body = (restaurantId: string, startAt: string, endAt: string, extra: Record<string, unknown> = {}) => ({
  userId: W,
  restaurantId,
  startAt,
  endAt,
  ...extra,
});
const MORNING = ['2027-03-05T13:00:00.000Z', '2027-03-05T17:00:00.000Z'] as const;
const OVERLAP = ['2027-03-05T16:00:00.000Z', '2027-03-05T20:00:00.000Z'] as const;

const code = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) => (e instanceof CalendarError ? e.code : `unexpected: ${String(e)}`),
  );

run('occupancy service (real Postgres)', () => {
  let t: CalendarTestDb;
  let now = T0;
  let deps: OccupancyDeps;

  beforeAll(async () => {
    t = await createCalendarTestDb();
    deps = { prisma: t.prisma, now: () => now, defaultTtlSeconds: 300 };
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    now = T0;
    await t.query('DELETE FROM occupancy_block; DELETE FROM outbox_event');
  });

  const blocks = async () =>
    (await t.query('SELECT id, user_id, kind, source_id, restaurant_id, replaces_block_id FROM occupancy_block ORDER BY start_at'))
      .rows as { id: string; user_id: string; kind: string; source_id: string | null; restaurant_id: string | null; replaces_block_id: string | null }[];
  const events = async (type: string) =>
    (await t.query('SELECT aggregate_id, aggregate_version, payload FROM outbox_event WHERE type = $1 ORDER BY seq', [type])).rows as {
      aggregate_id: string;
      aggregate_version: number;
      payload: Record<string, unknown>;
    }[];

  it('reserve returns a reservation that expires after the TTL (default 300 s, capped at 600 s) and emits reserved', async () => {
    const { reservation, replayed } = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    expect(replayed).toBe(false);
    expect(reservation.expiresAt).toBe(new Date(T0.getTime() + 300_000).toISOString());
    const capped = await reserve(deps, A, body(R_A, '2027-03-06T13:00:00Z', '2027-03-06T14:00:00Z', { ttlSeconds: 600 }), randomUUID());
    expect(capped.reservation.expiresAt).toBe(new Date(T0.getTime() + 600_000).toISOString());
    const ev = await events('calendar.occupancy.reserved');
    expect(ev[0]).toMatchObject({ aggregate_id: reservation.reservationId, aggregate_version: 1 });
    expect(ev[0]!.payload).toEqual({
      userId: W,
      range: { startAt: MORNING[0], endAt: MORNING[1] },
      reservationId: reservation.reservationId,
    });
  });

  it('two restaurants reserve overlapping time for one worker at once: exactly one wins, the other is OCCUPIED', async () => {
    const results = await Promise.all([
      code(reserve(deps, A, body(R_A, ...MORNING), randomUUID())),
      code(reserve(deps, B, body(R_B, ...OVERLAP), randomUUID())),
    ]);
    expect(results.sort()).toEqual(['OCCUPIED', 'ok']);
    expect(await blocks()).toHaveLength(1);
  });

  it('OCCUPIED carries no detail about what or where', async () => {
    await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    const err = await reserve(deps, B, body(R_B, ...OVERLAP), randomUUID()).catch((e: CalendarError) => e);
    expect(err).toBeInstanceOf(CalendarError);
    expect((err as CalendarError).message).toBe('OCCUPIED');
  });

  it('a committed SHIFT block also blocks other restaurants; adjacent time is fine', async () => {
    const r = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    await commit(deps, A, r.reservation.reservationId, randomUUID());
    expect(await code(reserve(deps, B, body(R_B, ...OVERLAP), randomUUID()))).toBe('OCCUPIED');
    expect(await code(reserve(deps, B, body(R_B, MORNING[1], '2027-03-05T21:00:00.000Z'), randomUUID()))).toBe('ok');
  });

  it('an expired reservation frees the time: the next reserve drops it and emits released', async () => {
    const r = await reserve(deps, A, body(R_A, ...MORNING, { ttlSeconds: 60 }), randomUUID());
    now = new Date(T0.getTime() + 61_000);
    expect(await code(reserve(deps, B, body(R_B, ...OVERLAP), randomUUID()))).toBe('ok');
    const ids = (await blocks()).map((b) => b.id);
    expect(ids).not.toContain(r.reservation.reservationId);
    expect((await events('calendar.occupancy.released')).map((e) => e.aggregate_id)).toEqual([r.reservation.reservationId]);
  });

  it('idempotent retry: same key + same body → same reservation (replayed); different body → IDEMPOTENCY_CONFLICT', async () => {
    const key = randomUUID();
    const first = await reserve(deps, A, body(R_A, ...MORNING), key);
    const again = await reserve(deps, A, body(R_A, ...MORNING), key);
    expect(again).toEqual({ reservation: first.reservation, replayed: true });
    expect(await code(reserve(deps, A, body(R_A, ...OVERLAP), key))).toBe('IDEMPOTENCY_CONFLICT');
    // Keys are scoped per restaurant: B's identical key is a different request.
    expect(await code(reserve(deps, B, { ...body(R_B, '2027-03-07T13:00:00Z', '2027-03-07T14:00:00Z') }, key))).toBe('ok');
    expect(await events('calendar.occupancy.reserved')).toHaveLength(2);
  });

  it('a retry after the reservation expired reserves afresh under the same key', async () => {
    const key = randomUUID();
    const first = await reserve(deps, A, body(R_A, ...MORNING, { ttlSeconds: 60 }), key);
    now = new Date(T0.getTime() + 120_000);
    const second = await reserve(deps, A, body(R_A, ...MORNING, { ttlSeconds: 60 }), key);
    expect(second.replayed).toBe(false);
    expect(second.reservation.reservationId).not.toBe(first.reservation.reservationId);
    expect(await blocks()).toHaveLength(1);
  });

  it('imported busy time blocks a reservation (OCCUPIED); another worker is unaffected', async () => {
    await t.query(
      `INSERT INTO occupancy_block (id, user_id, start_at, end_at, kind, source_id) VALUES ($1, $2, $3, $4, 'IMPORTED_BUSY', 'imp')`,
      [randomUUID(), W, '2027-03-05T15:00:00Z', '2027-03-05T15:30:00Z'],
    );
    expect(await code(reserve(deps, A, body(R_A, ...MORNING), randomUUID()))).toBe('OCCUPIED');
    expect(await code(reserve(deps, A, { ...body(R_A, ...MORNING), userId: W2 }, randomUUID()))).toBe('ok');
  });

  it('the caller can only reserve for its own restaurant', async () => {
    expect(await code(reserve(deps, A, body(R_B, ...MORNING), randomUUID()))).toBe('FORBIDDEN_TENANT');
  });

  it('commit makes a SHIFT block for the shift; repeating it is a no-op; expired → CONFLICT; other tenant → NOT_FOUND', async () => {
    const shiftId = randomUUID();
    const r = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    expect(await code(commit(deps, B, r.reservation.reservationId, shiftId))).toBe('NOT_FOUND');
    await commit(deps, A, r.reservation.reservationId, shiftId);
    await commit(deps, A, r.reservation.reservationId, shiftId);
    expect(await blocks()).toMatchObject([{ kind: 'SHIFT', source_id: shiftId, restaurant_id: R_A }]);
    expect(await code(commit(deps, A, r.reservation.reservationId, randomUUID()))).toBe('CONFLICT');

    const late = await reserve(deps, A, body(R_A, '2027-03-08T13:00:00Z', '2027-03-08T14:00:00Z', { ttlSeconds: 30 }), randomUUID());
    now = new Date(T0.getTime() + 31_000);
    expect(await code(commit(deps, A, late.reservation.reservationId, randomUUID()))).toBe('CONFLICT');
    expect(await code(commit(deps, A, randomUUID(), shiftId))).toBe('NOT_FOUND');
  });

  it('moving a staffed shift: the new time may overlap its own block; commit removes the old block', async () => {
    const shiftId = randomUUID();
    const r1 = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    await commit(deps, A, r1.reservation.reservationId, shiftId);

    const r2 = await reserve(
      deps,
      A,
      body(R_A, ...OVERLAP, { replacesReservationId: r1.reservation.reservationId }),
      randomUUID(),
    );
    // Before commit both exist; another shift still cannot take either time.
    expect(await blocks()).toHaveLength(2);
    expect(await code(reserve(deps, A, body(R_A, '2027-03-05T14:00:00Z', '2027-03-05T15:00:00Z'), randomUUID()))).toBe('OCCUPIED');

    await commit(deps, A, r2.reservation.reservationId, shiftId);
    expect(await blocks()).toMatchObject([{ id: r2.reservation.reservationId, kind: 'SHIFT', source_id: shiftId, replaces_block_id: null }]);
  });

  it('moving: if the new reservation is released instead, the old block stays', async () => {
    const shiftId = randomUUID();
    const r1 = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    await commit(deps, A, r1.reservation.reservationId, shiftId);
    const r2 = await reserve(deps, A, body(R_A, ...OVERLAP, { replacesReservationId: r1.reservation.reservationId }), randomUUID());
    await release(deps, A, r2.reservation.reservationId);
    expect(await blocks()).toMatchObject([{ id: r1.reservation.reservationId, kind: 'SHIFT' }]);
  });

  it("cannot replace another restaurant's block (UNPROCESSABLE), and it still conflicts", async () => {
    const r1 = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    await commit(deps, A, r1.reservation.reservationId, randomUUID());
    expect(
      await code(reserve(deps, B, body(R_B, ...OVERLAP, { replacesReservationId: r1.reservation.reservationId }), randomUUID())),
    ).toBe('UNPROCESSABLE');
  });

  it('release is idempotent, ignores other restaurants, and emits released once', async () => {
    const r = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    await release(deps, B, r.reservation.reservationId);
    expect(await blocks()).toHaveLength(1);
    await release(deps, A, r.reservation.reservationId);
    await release(deps, A, r.reservation.reservationId);
    await release(deps, A, randomUUID());
    expect(await blocks()).toHaveLength(0);
    expect(await events('calendar.occupancy.released')).toMatchObject([{ aggregate_id: r.reservation.reservationId, aggregate_version: 2 }]);
  });

  it('check-many: busy for SHIFT, live RESERVED and IMPORTED_BUSY; free otherwise (expired reservations are free)', async () => {
    await reserve(deps, A, body(R_A, ...MORNING, { ttlSeconds: 60 }), randomUUID());
    const items = [
      { userId: W, startAt: OVERLAP[0], endAt: OVERLAP[1] },
      { userId: W2, startAt: OVERLAP[0], endAt: OVERLAP[1] },
      { userId: W, startAt: MORNING[1], endAt: '2027-03-05T18:00:00.000Z' },
    ];
    expect(await checkMany(deps, { items })).toEqual([
      { userId: W, free: false },
      { userId: W2, free: true },
      { userId: W, free: true },
    ]);
    now = new Date(T0.getTime() + 61_000);
    expect((await checkMany(deps, { items: [items[0]!] }))[0]).toEqual({ userId: W, free: true });
  });

  it('expireReservations purges only expired reservations and emits released for each', async () => {
    const shiftId = randomUUID();
    const keep = await reserve(deps, A, body(R_A, ...MORNING), randomUUID());
    await commit(deps, A, keep.reservation.reservationId, shiftId);
    await reserve(deps, A, body(R_A, '2027-03-09T13:00:00Z', '2027-03-09T14:00:00Z', { ttlSeconds: 60 }), randomUUID());
    await reserve(deps, A, { ...body(R_A, '2027-03-09T13:00:00Z', '2027-03-09T14:00:00Z', { ttlSeconds: 60 }), userId: W2 }, randomUUID());
    await reserve(deps, A, body(R_A, '2027-03-10T13:00:00Z', '2027-03-10T14:00:00Z', { ttlSeconds: 600 }), randomUUID());
    now = new Date(T0.getTime() + 61_000);
    expect(await expireReservations(deps)).toBe(2);
    expect((await blocks()).map((b) => b.kind).sort()).toEqual(['RESERVED', 'SHIFT']);
    expect(await events('calendar.occupancy.released')).toHaveLength(2);
    expect(await expireReservations(deps)).toBe(0);
  });
});
