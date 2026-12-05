// Workforce acceptance scenarios (T305) on real Postgres (throwaway schema). Route handlers, the membership
// consumer and the outbox drain run as in production; only the Calendar client and the event bus are test doubles.
//   E9  two managers assign overlapping shifts to one person: one wins, the other gets 409 SHIFT_OVERLAP.
//   E12 duplicate and out-of-order inbound events, and the outbox versions of one shift, never regress state.
//   E21 Calendar down: Workforce keeps working and refuses only what needs occupancy; the bus down then up:
//       every event is published exactly once.
import { randomUUID } from 'node:crypto';
import { drainOutbox, InMemoryBus, type EventBus } from '@mesero/events';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { GET as drainGET } from '../app/api/internal/outbox/drain/route';
import { POST as assignPOST } from '../app/api/v1/shifts/[id]/assign/route';
import { PATCH as shiftPATCH } from '../app/api/v1/shifts/[id]/route';
import { POST as shiftsPOST } from '../app/api/v1/shifts/route';
import { POST as publishPOST } from '../app/api/v1/shifts/publish/route';
import { workforceEventsDb } from '../lib/events';
import { handleEvent } from '../server/events/consumer';
import { type CalendarClient, type Reservation } from '../server/shifts/calendar';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, withId, type TestKeys } from '../test/http-fixtures';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../test/workforce-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  calendar: undefined as unknown as CalendarClient,
  publicKeys: {} as Record<string, string>,
  cronSecret: 'test-cron-secret',
}));
vi.mock('../lib/env', () => ({
  env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys, CRON_SECRET: state.cronSecret }),
}));
vi.mock('../lib/deps', () => ({ shiftDeps: () => ({ prisma: state.prisma, calendar: state.calendar }) }));

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const ANA = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const BEN = { staffId: '00000000-0000-4000-8000-0000000000b2', userId: '00000000-0000-4000-8000-0000000000e2' };
const MGR1 = '00000000-0000-4000-8000-0000000000e5';
const MGR2 = '00000000-0000-4000-8000-0000000000e6';
const WRITE = ['shifts:write'];

/** Membership used by the inbound (E12) scenario; not seeded, the consumer creates it. */
const MEMBERSHIP = '00000000-0000-4000-8000-0000000000b9';
const MEMBER_USER = '00000000-0000-4000-8000-0000000000e9';

// Shifts sit 30 days ahead so they stay inside the 3-month scheduling horizon (T1503) on any run date.
const FUTURE_DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const FUTURE_NEXT_DAY = new Date(Date.now() + 31 * 86_400_000).toISOString().slice(0, 10);
const DAY = { from: `${FUTURE_DAY}T00:00:00.000Z`, to: `${FUTURE_NEXT_DAY}T00:00:00.000Z` };
const SHIFT = { startAt: `${FUTURE_DAY}T14:00:00.000Z`, endAt: `${FUTURE_DAY}T22:00:00.000Z` };
const OVERLAP_A = { startAt: `${FUTURE_DAY}T10:00:00.000Z`, endAt: `${FUTURE_DAY}T14:00:00.000Z` };
const OVERLAP_B = { startAt: `${FUTURE_DAY}T12:00:00.000Z`, endAt: `${FUTURE_DAY}T16:00:00.000Z` };

/** Grants every reservation, so the database exclusion constraint is the only guard against overlaps. */
class GrantingCalendar implements CalendarClient {
  async reserve(): Promise<Reservation> {
    return { reservationId: randomUUID(), expiresAt: new Date(Date.now() + 120_000) };
  }
  async commit(): Promise<void> {
    return;
  }
  async release(): Promise<void> {
    return;
  }
}

/** Calendar outage: every call fails. */
class DownCalendar implements CalendarClient {
  async reserve(): Promise<Reservation> {
    throw new Error('down');
  }
  async commit(): Promise<void> {
    throw new Error('down');
  }
  async release(): Promise<void> {
    throw new Error('down');
  }
}

/** Bus outage: every publish fails. */
const failingBus: EventBus = {
  async publish(): Promise<void> {
    throw new Error('bus down');
  },
};

const envelope = (
  type: string,
  version: number,
  id: string = randomUUID(),
  data: Record<string, unknown> = {
    membershipId: MEMBERSHIP,
    userId: MEMBER_USER,
    restaurantId: R,
    engagement: 'PERMANENT',
    displayName: 'Eli Ortiz',
  },
): EventEnvelope => ({
  id,
  type,
  schemaVersion: 1,
  occurredAt: '2027-01-01T00:00:00.000Z',
  tenantId: R,
  aggregateId: MEMBERSHIP,
  aggregateVersion: version,
  data,
});

run('workforce acceptance (real Postgres)', () => {
  let t: WorkforceTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createWorkforceTestDb();
    state.prisma = t.prisma;
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'SERVER', 'Mesero')`, [POS, R]);
    for (const [s, name] of [
      [ANA, 'Ana Ruiz'],
      [BEN, 'Ben Soto'],
    ] as const) {
      await t.query(
        `INSERT INTO staff_ref (membership_id, user_id, restaurant_id, display_name, status, engagement, updated_at)
         VALUES ($1, $2, $3, $4, 'ACTIVE', 'PERMANENT', now())`,
        [s.staffId, s.userId, R, name],
      );
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.query('DELETE FROM shift; DELETE FROM outbox_event; DELETE FROM processed_event; DELETE FROM idempotency_key');
    state.calendar = new GrantingCalendar();
  });

  /** Inserts a PUBLISHED, unstaffed shift directly (version 1). */
  const seedShift = async (window: { startAt: string; endAt: string }) => {
    const id = randomUUID();
    await t.query(
      `INSERT INTO shift (id, restaurant_id, staff_id, position_id, start_at, end_at, status, source, created_by, updated_at)
       VALUES ($1, $2, NULL, $3, $4, $5, 'PUBLISHED'::"ShiftStatus", 'SCHEDULE', $6, now())`,
      [id, R, POS, window.startAt, window.endAt, MGR1],
    );
    return id;
  };

  const shiftRow = async (id: string) =>
    (await t.query('SELECT staff_id, status, version FROM shift WHERE id = $1', [id])).rows[0] as {
      staff_id: string | null;
      status: string;
      version: number;
    };

  const assignAs = async (userId: string, shiftId: string, version = 1) =>
    assignPOST(
      apiRequest('POST', `/shifts/${shiftId}/assign`, {
        headers: await authFor(keys, userId, WRITE, R),
        body: { version, staffId: ANA.staffId },
      }),
      withId(shiftId),
    );

  const createAs = async (userId: string, window: { startAt: string; endAt: string }) => {
    const res = await shiftsPOST(
      apiRequest('POST', '/shifts', {
        headers: await authFor(keys, userId, WRITE, R),
        body: { restaurantId: R, positionId: POS, ...window },
      }),
      noParams(),
    );
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string; version: number };
  };

  const publishDay = async (userId: string) =>
    publishPOST(
      apiRequest('POST', '/shifts/publish', {
        headers: await authFor(keys, userId, WRITE, R),
        body: { restaurantId: R, ...DAY },
      }),
      noParams(),
    );

  const pendingIds = async () =>
    (await t.query('SELECT id FROM outbox_event WHERE published_at IS NULL ORDER BY seq')).rows.map((r) => r.id as string);

  // ── E9 ───────────────────────────────────────────────────────────────────────────────────────────

  it('E9_two_managers_assign_overlapping_shifts_one_409', async () => {
    const a = await seedShift(OVERLAP_A);
    const b = await seedShift(OVERLAP_B);

    const [r1, r2] = await Promise.all([assignAs(MGR1, a), assignAs(MGR2, b)]);
    expect([r1.status, r2.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    await expectProblem(loser, 409, 'SHIFT_OVERLAP');

    const rows = await t.prisma.shift.findMany({ where: { id: { in: [a, b] } } });
    expect(rows.filter((s) => s.staffId === ANA.staffId)).toHaveLength(1);
  });

  it('E9_sequential_second_assign_is_409_SHIFT_OVERLAP_and_the_shift_is_unchanged', async () => {
    const a = await seedShift(OVERLAP_A);
    const b = await seedShift(OVERLAP_B);

    expect((await assignAs(MGR1, a)).status).toBe(200);
    const before = await shiftRow(b);
    await expectProblem(await assignAs(MGR2, b), 409, 'SHIFT_OVERLAP');
    expect(await shiftRow(b)).toEqual(before);
    expect(before).toMatchObject({ staff_id: null, version: 1 });
  });

  // ── E12 ──────────────────────────────────────────────────────────────────────────────────────────

  it('E12_inbound_activated_ended_then_replays_leave_StaffRef_ENDED', async () => {
    await t.query('DELETE FROM staff_ref WHERE membership_id = $1', [MEMBERSHIP]);
    const activated = envelope('core.membership.activated', 1);
    expect(await handleEvent(t.prisma, activated)).toBe('processed');
    expect(await handleEvent(t.prisma, envelope('core.membership.ended', 2))).toBe('processed');
    expect(await handleEvent(t.prisma, activated)).toBe('duplicate');
    expect(await handleEvent(t.prisma, envelope('core.membership.activated', 1))).toBe('stale');

    const row = (await t.query('SELECT status FROM staff_ref WHERE membership_id = $1', [MEMBERSHIP])).rows[0];
    expect(row).toMatchObject({ status: 'ENDED' });
  });

  it('E12_outbound_create_assign_update_versions_strictly_increase_with_unique_event_ids', async () => {
    const created = await createAs(MGR1, SHIFT);
    expect(created.version).toBe(1);

    const assigned = await assignAs(MGR1, created.id, 1);
    expect(assigned.status).toBe(200);
    expect(await assigned.json()).toMatchObject({ version: 2, staffId: ANA.staffId });

    const updated = await shiftPATCH(
      apiRequest('PATCH', `/shifts/${created.id}`, {
        headers: await authFor(keys, MGR1, WRITE, R),
        body: { version: 2, note: 'Cover for Ben' },
      }),
      withId(created.id),
    );
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ version: 3 });

    const events = (
      await t.query('SELECT id, type, aggregate_version FROM outbox_event WHERE aggregate_id = $1 ORDER BY seq', [created.id])
    ).rows as { id: string; type: string; aggregate_version: number }[];
    expect(events.map((e) => e.type)).toEqual([
      'workforce.shift.changed',
      'workforce.shift.assigned',
      'workforce.shift.changed',
    ]);
    const versions = events.map((e) => Number(e.aggregate_version));
    expect(versions).toEqual([1, 2, 3]);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    expect(versions.at(-1)).toBe((await shiftRow(created.id)).version);
  });

  // ── E21 ──────────────────────────────────────────────────────────────────────────────────────────

  it('E21_calendar_down_unstaffed_create_and_publish_work_and_assign_is_503_with_no_change', async () => {
    state.calendar = new DownCalendar();
    const created = await createAs(MGR1, SHIFT);
    expect((await publishDay(MGR1)).status).toBe(200);
    const before = await shiftRow(created.id);
    expect(before).toMatchObject({ staff_id: null, status: 'PUBLISHED' });

    await expectProblem(await assignAs(MGR1, created.id, before.version), 503, 'UNAVAILABLE');
    expect(await shiftRow(created.id)).toEqual(before);

    const assignedEvents = await t.query(
      `SELECT id FROM outbox_event WHERE aggregate_id = $1 AND type = 'workforce.shift.assigned'`,
      [created.id],
    );
    expect(assignedEvents.rows).toHaveLength(0);
  });

  it('E21_bus_down_then_up_publishes_every_event_exactly_once', async () => {
    await createAs(MGR1, SHIFT);
    await createAs(MGR1, OVERLAP_A);
    expect((await publishDay(MGR1)).status).toBe(200);
    const pending = await pendingIds();
    expect(pending.length).toBeGreaterThan(0);

    const db = workforceEventsDb(t.prisma);
    const down = await drainOutbox({ db, bus: failingBus });
    expect(down).toMatchObject({ ran: true, published: 0 });
    expect(down.failed).toBeGreaterThanOrEqual(1);
    expect(await pendingIds()).toEqual(pending);

    const bus = new InMemoryBus();
    const up = await drainOutbox({ db, bus });
    expect(up).toMatchObject({ ran: true, published: pending.length, failed: 0 });
    expect(await pendingIds()).toEqual([]);
    const delivered = bus.published.map((e) => e.id);
    expect(delivered.sort()).toEqual([...pending].sort());
    expect(new Set(delivered).size).toBe(pending.length);

    const again = await drainOutbox({ db, bus });
    expect(again).toMatchObject({ ran: true, published: 0, failed: 0 });
    expect(bus.published).toHaveLength(pending.length);
  });

  it('E21_drain_route_rejects_calls_without_the_cron_secret', async () => {
    const url = 'http://workforce.test/api/internal/outbox/drain';
    const none = await drainGET(new Request(url));
    expect(none.status).toBe(401);
    expect(await none.json()).toMatchObject({ code: 'UNAUTHENTICATED' });

    const wrong = await drainGET(new Request(url, { headers: { authorization: 'Bearer nope' } }));
    expect(wrong.status).toBe(401);
  });
});
