// POST /availability/team (T1600) on real Postgres: tenant check, shared people only, busy time from elsewhere only.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../../generated/prisma/client';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../../../../../test/calendar-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../../test/http-fixtures';
import {
  NOW,
  OTHER_WORKER,
  R1,
  R2,
  WORKER,
  insertBlock,
  resetAvailabilityTables,
} from '../../../../../server/availability/test-fixtures';
import { POST } from './route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  now: new Date('2027-03-01T12:00:00Z'),
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../server/availability/deps', () => ({
  availabilityDeps: () => ({ prisma: state.prisma, now: () => state.now }),
}));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;
const READ = ['availability:read'];
const STRANGER = '00000000-0000-4000-8000-0000000000e9';

/** The week of Monday 2027-03-01 (UTC bounds are enough here). */
const RANGE = { startAt: '2027-03-01T00:00:00.000Z', endAt: '2027-03-08T00:00:00.000Z' };

run('POST /availability/team (real Postgres)', () => {
  let t: CalendarTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createCalendarTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    state.now = NOW;
    await resetAvailabilityTables(t);
    // Both workers: Monday 09:00-17:00 Puerto Rico (13:00Z-21:00Z).
    for (const user of [WORKER, OTHER_WORKER]) {
      await t.query(
        `INSERT INTO availability_rule (id, user_id, kind, weekday, start_minute, end_minute, timezone)
         VALUES ($1, $2, 'WEEKLY', 0, 540, 1020, 'America/Puerto_Rico')`,
        [randomUUID(), user],
      );
    }
  });

  const share = (user: string, restaurantId: string) =>
    t.query(`INSERT INTO availability_share (user_id, restaurant_id) VALUES ($1, $2)`, [user, restaurantId]);
  const post = async (body: unknown, opts: { tenant?: string; scope?: string[] } = {}) =>
    POST(
      apiRequest('POST', '/availability/team', {
        headers: await authFor(keys, 'owner-user', opts.scope ?? READ, opts.tenant),
        body,
      }),
      noParams(),
    );
  const base = (over: Record<string, unknown> = {}) => ({
    restaurantId: R1,
    userIds: [WORKER, OTHER_WORKER, STRANGER],
    ...RANGE,
    ...over,
  });

  it('401 without a token, 403 with the wrong scope, 403 FORBIDDEN_TENANT for another restaurant', async () => {
    const anonymous = await POST(apiRequest('POST', '/availability/team', { body: base() }), noParams());
    expect(anonymous.status).toBe(401);
    await expectProblem(await post(base(), { tenant: R1, scope: ['shifts:read'] }), 403, 'FORBIDDEN');
    await expectProblem(await post(base(), { tenant: R2 }), 403, 'FORBIDDEN_TENANT');
    await expectProblem(await post(base()), 403, 'FORBIDDEN_TENANT');
  });

  it('shared people get their windows; unshared (or shared elsewhere, or unknown) get shared:false and nothing', async () => {
    await share(WORKER, R1);
    await share(OTHER_WORKER, R2); // shared with another restaurant only
    await insertBlock(t, { user: OTHER_WORKER, kind: 'IMPORTED_BUSY', start: '2027-03-01T14:00:00Z', end: '2027-03-01T15:00:00Z' });

    const res = await post(base(), { tenant: R1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      people: [
        {
          userId: WORKER,
          shared: true,
          windows: [{ startAt: '2027-03-01T13:00:00.000Z', endAt: '2027-03-01T21:00:00.000Z' }],
          busy: [],
        },
        { userId: OTHER_WORKER, shared: false, windows: [], busy: [] },
        { userId: STRANGER, shared: false, windows: [], busy: [] },
      ],
    });
  });

  it('busy is time taken elsewhere: other restaurants, live reservations, imported calendars; never this restaurant', async () => {
    await share(WORKER, R1);
    // This restaurant's own shift and reservation: left out (they are the board's shifts).
    await insertBlock(t, { kind: 'SHIFT', restaurant: R1, start: '2027-03-02T13:00:00Z', end: '2027-03-02T15:00:00Z' });
    await insertBlock(t, { kind: 'RESERVED', restaurant: R1, start: '2027-03-02T16:00:00Z', end: '2027-03-02T17:00:00Z' });
    // Elsewhere: kept, merged and clipped to the range, without kind or place.
    await insertBlock(t, { kind: 'SHIFT', restaurant: R2, start: '2027-03-06T21:00:00Z', end: '2027-03-07T03:00:00Z' });
    await insertBlock(t, { kind: 'IMPORTED_BUSY', start: '2027-03-07T02:00:00Z', end: '2027-03-07T04:00:00Z' });
    await insertBlock(t, { kind: 'RESERVED', restaurant: R2, start: '2027-03-07T23:00:00Z', end: '2027-03-08T02:00:00Z' });
    // Expired reservation elsewhere: not busy.
    await insertBlock(t, {
      kind: 'RESERVED',
      restaurant: R2,
      start: '2027-03-05T13:00:00Z',
      end: '2027-03-05T14:00:00Z',
      expires: '2027-03-01T11:00:00Z',
    });

    const res = await post(base({ userIds: [WORKER] }), { tenant: R1 });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { people: { busy: unknown[] }[] };
    expect(body.people[0]!.busy).toEqual([
      { startAt: '2027-03-06T21:00:00.000Z', endAt: '2027-03-07T04:00:00.000Z' },
      { startAt: '2027-03-07T23:00:00.000Z', endAt: '2027-03-08T00:00:00.000Z' },
    ]);
  });

  it('no busy time for someone who has not shared with this restaurant', async () => {
    await insertBlock(t, { kind: 'SHIFT', restaurant: R2, start: '2027-03-02T13:00:00Z', end: '2027-03-02T15:00:00Z' });
    const res = await post(base({ userIds: [WORKER] }), { tenant: R1 });
    expect(await res.json()).toEqual({ people: [{ userId: WORKER, shared: false, windows: [], busy: [] }] });
  });

  it('repeated ids come back once, in request order', async () => {
    await share(WORKER, R1);
    const res = await post(base({ userIds: [STRANGER, WORKER, STRANGER] }), { tenant: R1 });
    const body = (await res.json()) as { people: { userId: string }[] };
    expect(body.people.map((p) => p.userId)).toEqual([STRANGER, WORKER]);
  });

  it('validates the body: at least one id, at most 100, start before end, at most 62 days', async () => {
    await expectProblem(await post(base({ userIds: [] }), { tenant: R1 }), 400, 'VALIDATION');
    const many = Array.from({ length: 101 }, () => randomUUID());
    await expectProblem(await post(base({ userIds: many }), { tenant: R1 }), 400, 'VALIDATION');
    await expectProblem(await post(base({ startAt: RANGE.endAt, endAt: RANGE.startAt }), { tenant: R1 }), 400, 'VALIDATION');
    await expectProblem(await post(base({ endAt: '2027-05-03T00:00:00.000Z' }), { tenant: R1 }), 400, 'VALIDATION');
  });
});
