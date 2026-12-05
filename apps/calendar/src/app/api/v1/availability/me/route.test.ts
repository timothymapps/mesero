// GET/PUT /availability/me on real Postgres: rule replacement, time zone validation, auth and the outbox.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../../generated/prisma/client';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../../../../../test/calendar-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../../test/http-fixtures';
import { NOW, WORKER, insertBlock, outboxRows, resetAvailabilityTables, rowAt } from '../../../../../server/availability/test-fixtures';
import { GET, PUT } from './route';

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
const WRITE = ['availability:write'];

/** Monday 09:00-17:00 Puerto Rico (UTC-4, no DST), time zone defaulted by the server. */
const MONDAY = { kind: 'WEEKLY', weekday: 0, startMinute: 540, endMinute: 1020 };
const TUESDAY_NY = { kind: 'WEEKLY', weekday: 1, startMinute: 600, endMinute: 900, timezone: 'America/New_York' };
const ONE_OFF = { kind: 'ONE_OFF', startAt: '2027-03-10T10:00:00.000Z', endAt: '2027-03-10T12:00:00.000Z' };

run('availability/me routes (real Postgres)', () => {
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

  const put = async (body: unknown, scope = WRITE) =>
    PUT(apiRequest('PUT', '/availability/me', { headers: await authFor(keys, WORKER, scope), body }), noParams());
  const get = async (scope = READ) => GET(apiRequest('GET', '/availability/me', { headers: await authFor(keys, WORKER, scope) }), noParams());

  it('401 without a token and 403 with the wrong scope', async () => {
    expect((await GET(apiRequest('GET', '/availability/me'), noParams())).status).toBe(401);
    await expectProblem(await get(['shifts:read']), 403, 'FORBIDDEN');
    await expectProblem(await put({ rules: [] }, READ), 403, 'FORBIDDEN');
  });

  it('a new user has no rules and no shares', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rules: [], sharedWith: [] });
  });

  it('PUT replaces every rule and defaults the weekly zone to America/Puerto_Rico', async () => {
    const first = await put({ rules: [TUESDAY_NY, MONDAY, ONE_OFF] });
    expect(first.status).toBe(200);
    // Canonical order: weekly rules by weekday, then one-off rules.
    expect(await first.json()).toEqual({
      rules: [
        { kind: 'WEEKLY', weekday: 0, startMinute: 540, endMinute: 1020, timezone: 'America/Puerto_Rico' },
        { kind: 'WEEKLY', weekday: 1, startMinute: 600, endMinute: 900, timezone: 'America/New_York' },
        { kind: 'ONE_OFF', startAt: ONE_OFF.startAt, endAt: ONE_OFF.endAt },
      ],
      sharedWith: [],
    });

    const second = await put({ rules: [{ ...MONDAY, startMinute: 600 }] });
    expect(second.status).toBe(200);
    const rows = await t.query('SELECT count(*)::int AS n FROM availability_rule WHERE user_id = $1', [WORKER]);
    expect(rowAt(rows.rows, 0)).toEqual({ n: 1 });
    const body = await (await get()).json();
    expect(body.rules).toEqual([{ kind: 'WEEKLY', weekday: 0, startMinute: 600, endMinute: 1020, timezone: 'America/Puerto_Rico' }]);

    expect(await (await put({ rules: [] })).json()).toEqual({ rules: [], sharedWith: [] });
  });

  it('an invalid IANA time zone is 400 VALIDATION and nothing is replaced', async () => {
    await put({ rules: [MONDAY] });
    const res = await put({ rules: [MONDAY, { ...TUESDAY_NY, timezone: 'Mars/Olympus' }] });
    const problem = await expectProblem(res, 400, 'VALIDATION');
    expect(problem.fields).toEqual({ 'rules.1.timezone': 'must be a valid IANA time zone' });
    expect((await (await get()).json()).rules).toHaveLength(1);
  });

  it('a rule with startMinute >= endMinute is 400 VALIDATION', async () => {
    await expectProblem(await put({ rules: [{ ...MONDAY, startMinute: 1000, endMinute: 900 }] }), 400, 'VALIDATION');
  });

  it('each change writes one outbox row, aggregateVersion 1 then 2; windows are rules only, never occupancy', async () => {
    // A SHIFT and an IMPORTED_BUSY block inside the Monday window must not change the published windows.
    await insertBlock(t, { kind: 'SHIFT', start: '2027-03-01T14:00:00Z', end: '2027-03-01T15:00:00Z' });
    await insertBlock(t, { kind: 'IMPORTED_BUSY', start: '2027-03-01T16:00:00Z', end: '2027-03-01T17:00:00Z' });

    expect((await put({ rules: [MONDAY] })).status).toBe(200);
    let rows = await outboxRows(t);
    expect(rows).toHaveLength(1);
    expect(rowAt(rows, 0)).toMatchObject({ type: 'calendar.availability.updated', aggregate_id: WORKER, aggregate_version: 1 });
    expect(rowAt(rows, 0).payload.userId).toBe(WORKER);
    expect(rowAt(rows, 0).payload.sharedWith).toEqual([]);
    // Mondays from 2027-03-01 up to the 93-day horizon: Mar 1, 8, 15, 22, 29, Apr 5, 12, 19, 26, May 3, 10, 17, 24, 31.
    expect(rowAt(rows, 0).payload.windows).toHaveLength(14);
    expect(rowAt(rows, 0).payload.windows[0]).toEqual({ startAt: '2027-03-01T13:00:00.000Z', endAt: '2027-03-01T21:00:00.000Z' });
    // T1400: the worker's own windows travel too, even with nothing shared.
    expect(rowAt(rows, 0).payload.ownWindows).toEqual(rowAt(rows, 0).payload.windows);

    expect((await put({ rules: [] })).status).toBe(200);
    rows = await outboxRows(t);
    expect(rows.map((r) => r.aggregate_version)).toEqual([1, 2]);
    expect(rowAt(rows, 1).payload.windows).toEqual([]);
    expect(rowAt(rows, 1).payload.ownWindows).toEqual([]);
  });
});
