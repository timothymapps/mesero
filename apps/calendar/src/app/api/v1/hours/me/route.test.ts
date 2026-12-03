// GET /hours/me on real Postgres: SHIFT minutes across restaurants, clipped to the Puerto Rico week.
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
import { GET } from './route';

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

// The Puerto Rico week of Monday 2027-03-01 is [2027-03-01T04:00Z, 2027-03-08T04:00Z).
run('GET /hours/me (real Postgres)', () => {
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
  });

  const hours = async (weekStart: string | undefined, scope = READ) => {
    const qs = weekStart === undefined ? '' : `?weekStart=${weekStart}`;
    return GET(apiRequest('GET', `/hours/me${qs}`, { headers: await authFor(keys, WORKER, scope) }), noParams());
  };

  it('401 without a token, 403 with the wrong scope', async () => {
    expect((await GET(apiRequest('GET', '/hours/me?weekStart=2027-03-01'), noParams())).status).toBe(401);
    await expectProblem(await hours('2027-03-01', ['shifts:read']), 403, 'FORBIDDEN');
  });

  it('sums SHIFT blocks across restaurants and clips them at the week edges', async () => {
    // Ends before the week starts (04:00Z): 0 minutes.
    await insertBlock(t, { restaurant: R1, kind: 'SHIFT', start: '2027-02-28T18:00:00Z', end: '2027-03-01T02:00:00Z' });
    // Starts before the week, ends inside it: 04:00Z-06:00Z = 120 minutes.
    await insertBlock(t, { restaurant: R1, kind: 'SHIFT', start: '2027-03-01T02:00:00Z', end: '2027-03-01T06:00:00Z' });
    // Second restaurant, ends after the week: 20:00Z Sunday to 04:00Z next Monday = 480 minutes.
    await insertBlock(t, { restaurant: R2, kind: 'SHIFT', start: '2027-03-07T20:00:00Z', end: '2027-03-08T06:00:00Z' });
    // Next week: 0 minutes.
    await insertBlock(t, { restaurant: R2, kind: 'SHIFT', start: '2027-03-08T06:00:00Z', end: '2027-03-08T14:00:00Z' });
    // Not scheduled time: RESERVED (live), IMPORTED_BUSY, another person's SHIFT.
    await insertBlock(t, { restaurant: R1, kind: 'RESERVED', start: '2027-03-03T10:00:00Z', end: '2027-03-03T12:00:00Z' });
    await insertBlock(t, { kind: 'IMPORTED_BUSY', start: '2027-03-03T14:00:00Z', end: '2027-03-03T16:00:00Z' });
    await insertBlock(t, { user: OTHER_WORKER, restaurant: R1, kind: 'SHIFT', start: '2027-03-02T10:00:00Z', end: '2027-03-02T14:00:00Z' });

    const res = await hours('2027-03-01');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ weekStart: '2027-03-01', scheduledMinutes: 600 });
  });

  it('a week with no shifts is 0 minutes', async () => {
    expect(await (await hours('2027-03-01')).json()).toEqual({ weekStart: '2027-03-01', scheduledMinutes: 0 });
  });

  it('weekStart must be a Monday: 400 for a Tuesday, a missing or an impossible date', async () => {
    const tuesday = await hours('2027-03-02');
    await expectProblem(tuesday, 400, 'VALIDATION');
    await expectProblem(await hours(undefined), 400, 'VALIDATION');
    await expectProblem(await hours('2027-02-30'), 400, 'VALIDATION');
    await expectProblem(await hours('03/01/2027'), 400, 'VALIDATION');
  });
});
