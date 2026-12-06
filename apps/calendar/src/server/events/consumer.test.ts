// T405 on real Postgres: workforce.shift.* keeps SHIFT blocks in sync; duplicate and out-of-order deliveries
// change nothing (E12); the event racing the saga's commit adopts the reservation; real overlaps emit
// calendar.occupancy.conflict instead of inserting; restaurant.updated feeds restaurant_ref.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../../test/calendar-test-db';
import { commit, reserve, type OccupancyDeps } from '../occupancy/service';
import { handleEvent } from './consumer';

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const ANA = '00000000-0000-4000-8000-0000000000e1';
const BEN = '00000000-0000-4000-8000-0000000000e2';
const STAFF = '00000000-0000-4000-8000-0000000000b1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const NOW = new Date('2027-03-01T12:00:00.000Z');
const AM = { startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' };
const PM = { startAt: '2027-03-05T18:00:00.000Z', endAt: '2027-03-05T22:00:00.000Z' };

function shiftEvent(
  type: 'assigned' | 'changed' | 'cancelled' | 'published',
  shiftId: string,
  version: number,
  data: { userId: string | null; startAt: string; endAt: string; restaurantId?: string; status?: string; previousStatus?: string },
  id: string = randomUUID(),
): EventEnvelope {
  const restaurantId = data.restaurantId ?? R;
  return {
    id,
    type: `workforce.shift.${type}`,
    schemaVersion: 1,
    occurredAt: NOW.toISOString(),
    tenantId: restaurantId,
    aggregateId: shiftId,
    aggregateVersion: version,
    data: {
      shiftId,
      restaurantId,
      staffId: data.userId ? STAFF : null,
      userId: data.userId,
      startAt: data.startAt,
      endAt: data.endAt,
      positionId: POS,
      version,
      ...(data.status ? { status: data.status } : {}),
      ...(data.previousStatus ? { previousStatus: data.previousStatus } : {}),
    },
  };
}

run('calendar consumer (real Postgres)', () => {
  let t: CalendarTestDb;
  let deps: OccupancyDeps;
  const apply = (e: EventEnvelope) => handleEvent(t.prisma, e, () => NOW);

  beforeAll(async () => {
    t = await createCalendarTestDb();
    deps = { prisma: t.prisma, now: () => NOW, defaultTtlSeconds: 300 };
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM occupancy_block; DELETE FROM outbox_event; DELETE FROM processed_event; DELETE FROM restaurant_ref');
  });

  const shiftBlocks = async () =>
    (
      await t.query(
        `SELECT user_id, source_id, restaurant_id, to_char(start_at AT TIME ZONE 'UTC', 'HH24:MI') AS s, kind
           FROM occupancy_block WHERE kind = 'SHIFT' ORDER BY start_at, user_id`,
      )
    ).rows as { user_id: string; source_id: string; restaurant_id: string; s: string; kind: string }[];
  const conflicts = async () =>
    (await t.query(`SELECT aggregate_id, payload FROM outbox_event WHERE type = 'calendar.occupancy.conflict'`)).rows as {
      aggregate_id: string;
      payload: { userId: string; reservationId: string | null };
    }[];

  it('assigned creates the SHIFT block; changed moves it; unassigned and cancelled remove it', async () => {
    const shift = randomUUID();
    expect(await apply(shiftEvent('assigned', shift, 2, { userId: ANA, ...AM }))).toBe('processed');
    expect(await shiftBlocks()).toEqual([{ user_id: ANA, source_id: shift, restaurant_id: R, s: '13:00', kind: 'SHIFT' }]);

    await apply(shiftEvent('changed', shift, 3, { userId: ANA, ...PM }));
    expect((await shiftBlocks()).map((b) => b.s)).toEqual(['18:00']);

    await apply(shiftEvent('changed', shift, 4, { userId: BEN, ...PM }));
    expect((await shiftBlocks()).map((b) => b.user_id)).toEqual([BEN]);

    await apply(shiftEvent('changed', shift, 5, { userId: null, ...PM }));
    expect(await shiftBlocks()).toEqual([]);

    await apply(shiftEvent('assigned', shift, 6, { userId: ANA, ...AM }));
    await apply(shiftEvent('cancelled', shift, 7, { userId: ANA, ...AM }));
    expect(await shiftBlocks()).toEqual([]);
  });

  // T1604 decision, pinned: Calendar holds the person's time for a DRAFT shift that has a person (the owner is
  // planning; other restaurants see only "ocupado"). It ignores `status`, so these hold on the event path too.
  it('a draft with a person holds that time as a SHIFT block; an unassigned draft holds nothing (T1604 decision)', async () => {
    const draft = randomUUID();
    expect(await apply(shiftEvent('changed', draft, 2, { userId: ANA, ...AM, status: 'DRAFT' }))).toBe('processed');
    expect(await shiftBlocks()).toEqual([{ user_id: ANA, source_id: draft, restaurant_id: R, s: '13:00', kind: 'SHIFT' }]);

    const open = randomUUID();
    await apply(shiftEvent('changed', open, 2, { userId: null, ...PM, status: 'DRAFT' }));
    expect((await shiftBlocks()).map((b) => b.source_id)).toEqual([draft]);
  });

  it('a cancelled draft releases its hold (T1604 decision)', async () => {
    const draft = randomUUID();
    await apply(shiftEvent('changed', draft, 2, { userId: ANA, ...AM, status: 'DRAFT' }));
    await apply(shiftEvent('cancelled', draft, 3, { userId: ANA, ...AM, status: 'CANCELLED', previousStatus: 'DRAFT' }));
    expect(await shiftBlocks()).toEqual([]);
  });

  it('a draft overlapping another restaurant shift still emits calendar.occupancy.conflict, now naming the draft (T1606)', async () => {
    const other = randomUUID();
    await apply(shiftEvent('assigned', other, 2, { userId: ANA, ...AM, restaurantId: R2 }));
    const draft = randomUUID();
    const overlapping = { startAt: '2027-03-05T16:00:00.000Z', endAt: '2027-03-05T20:00:00.000Z' };
    await apply(shiftEvent('changed', draft, 2, { userId: ANA, ...overlapping, status: 'DRAFT' }));
    expect((await shiftBlocks()).map((b) => b.source_id)).toEqual([other]);
    expect((await conflicts()).map((c) => c.aggregate_id)).toEqual([draft]);
    expect((await conflicts())[0]!.payload).toMatchObject({ shiftId: draft, restaurantId: R, status: 'DRAFT' });
  });

  it('a published clash carries its shift id, restaurant and status on the conflict (T1606)', async () => {
    await apply(shiftEvent('assigned', randomUUID(), 2, { userId: ANA, ...AM, restaurantId: R2 }));
    const shift = randomUUID();
    const overlapping = { startAt: '2027-03-05T16:00:00.000Z', endAt: '2027-03-05T20:00:00.000Z' };
    await apply(shiftEvent('assigned', shift, 2, { userId: ANA, ...overlapping, status: 'PUBLISHED' }));
    expect((await conflicts())[0]!.payload).toMatchObject({ shiftId: shift, restaurantId: R, status: 'PUBLISHED' });
  });

  it('E12_duplicate_event_leaves_calendar_state_unchanged', async () => {
    const shift = randomUUID();
    const assigned = shiftEvent('assigned', shift, 2, { userId: ANA, ...AM });
    expect(await apply(assigned)).toBe('processed');
    const before = await shiftBlocks();
    expect(await apply(assigned)).toBe('duplicate');
    expect(await shiftBlocks()).toEqual(before);
  });

  it('E12_out_of_order_event_does_not_regress_calendar_state', async () => {
    const shift = randomUUID();
    // v3 (moved to the afternoon) arrives before v2 (assigned in the morning).
    expect(await apply(shiftEvent('changed', shift, 3, { userId: ANA, ...PM }))).toBe('processed');
    expect(await apply(shiftEvent('assigned', shift, 2, { userId: ANA, ...AM }))).toBe('stale');
    expect((await shiftBlocks()).map((b) => b.s)).toEqual(['18:00']);
    // A late cancel of an older version does not remove the newer state either.
    expect(await apply(shiftEvent('cancelled', shift, 1, { userId: ANA, ...PM }))).toBe('stale');
    expect(await shiftBlocks()).toHaveLength(1);
  });

  it('an event for a shift the saga already committed changes nothing', async () => {
    const shift = randomUUID();
    const r = await reserve(deps, { tenantId: R }, { userId: ANA, restaurantId: R, ...AM }, randomUUID());
    await commit(deps, { tenantId: R }, r.reservation.reservationId, shift);
    await apply(shiftEvent('assigned', shift, 2, { userId: ANA, ...AM }));
    const rows = (await t.query('SELECT id, kind FROM occupancy_block')).rows;
    expect(rows).toEqual([{ id: r.reservation.reservationId, kind: 'SHIFT' }]);
    expect(await conflicts()).toEqual([]);
  });

  it('the event arriving before the saga commit adopts the reservation; the late commit is a no-op', async () => {
    const shift = randomUUID();
    const r = await reserve(deps, { tenantId: R }, { userId: ANA, restaurantId: R, ...AM }, randomUUID());
    await apply(shiftEvent('assigned', shift, 2, { userId: ANA, ...AM }));
    expect((await t.query('SELECT id, kind, source_id FROM occupancy_block')).rows).toEqual([
      { id: r.reservation.reservationId, kind: 'SHIFT', source_id: shift },
    ]);
    await commit(deps, { tenantId: R }, r.reservation.reservationId, shift);
    expect((await t.query('SELECT count(*)::int AS n FROM occupancy_block')).rows[0]).toEqual({ n: 1 });
    expect(await conflicts()).toEqual([]);
  });

  it('a move whose event arrives before the commit: adopts the new reservation and drops the old block', async () => {
    const shift = randomUUID();
    const r1 = await reserve(deps, { tenantId: R }, { userId: ANA, restaurantId: R, ...AM }, randomUUID());
    await commit(deps, { tenantId: R }, r1.reservation.reservationId, shift);
    const moved = { startAt: '2027-03-05T15:00:00.000Z', endAt: '2027-03-05T19:00:00.000Z' };
    const r2 = await reserve(
      deps,
      { tenantId: R },
      { userId: ANA, restaurantId: R, ...moved, replacesReservationId: r1.reservation.reservationId },
      randomUUID(),
    );
    await apply(shiftEvent('changed', shift, 3, { userId: ANA, ...moved }));
    await commit(deps, { tenantId: R }, r2.reservation.reservationId, shift);
    expect((await t.query('SELECT id, kind FROM occupancy_block')).rows).toEqual([{ id: r2.reservation.reservationId, kind: 'SHIFT' }]);
  });

  it("an overlap with another restaurant's shift emits calendar.occupancy.conflict and inserts nothing", async () => {
    const other = randomUUID();
    await apply(shiftEvent('assigned', other, 2, { userId: ANA, ...AM, restaurantId: R2 }));
    const shift = randomUUID();
    const overlapping = { startAt: '2027-03-05T16:00:00.000Z', endAt: '2027-03-05T20:00:00.000Z' };
    expect(await apply(shiftEvent('assigned', shift, 2, { userId: ANA, ...overlapping }))).toBe('processed');
    expect((await shiftBlocks()).map((b) => b.source_id)).toEqual([other]);
    const c = await conflicts();
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ aggregate_id: shift, payload: { userId: ANA, reservationId: null } });
  });

  it("a live reservation of another restaurant (no source) also counts as a clash", async () => {
    await reserve(deps, { tenantId: R2 }, { userId: ANA, restaurantId: R2, ...AM }, randomUUID());
    await apply(shiftEvent('assigned', randomUUID(), 2, { userId: ANA, ...AM }));
    expect(await shiftBlocks()).toEqual([]);
    expect(await conflicts()).toHaveLength(1);
  });

  it('an expired reservation does not clash', async () => {
    await reserve(deps, { tenantId: R2 }, { userId: ANA, restaurantId: R2, ...AM, ttlSeconds: 1 }, randomUUID());
    const later = new Date(NOW.getTime() + 5_000);
    await handleEvent(t.prisma, shiftEvent('assigned', randomUUID(), 2, { userId: ANA, ...AM }), () => later);
    expect(await shiftBlocks()).toHaveLength(1);
    expect(await conflicts()).toEqual([]);
  });

  it('core.restaurant.updated upserts restaurant_ref; a stale update does not regress the name', async () => {
    const ev = (version: number, name: string): EventEnvelope => ({
      id: randomUUID(),
      type: 'core.restaurant.updated',
      schemaVersion: 1,
      occurredAt: NOW.toISOString(),
      tenantId: R,
      aggregateId: R,
      aggregateVersion: version,
      data: {
        restaurantId: R,
        name,
        slug: 'la-placita',
        townCode: 'SAN_JUAN',
        description: null,
        logoUrl: null,
        tipPolicy: 'POOLED',
        tipNote: null,
        isListed: true,
        version,
      },
    });
    expect(await apply(ev(2, 'La Placita'))).toBe('processed');
    expect(await apply(ev(1, 'Old Name'))).toBe('stale');
    expect((await t.query('SELECT name, version FROM restaurant_ref')).rows).toEqual([{ name: 'La Placita', version: 2 }]);
  });

  it('other event types are ignored', async () => {
    const e = { ...shiftEvent('assigned', randomUUID(), 1, { userId: ANA, ...AM }), type: 'marketplace.offer.created' };
    expect(await apply(e)).toBe('ignored');
  });
});
