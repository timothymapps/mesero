// GET /availability on real Postgres: tenant and share checks, freeOnly subtraction, range limits.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../../../../test/calendar-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import {
  NOW,
  OTHER_WORKER,
  R1,
  R2,
  WORKER,
  insertBlock,
  resetAvailabilityTables,
} from '../../../../server/availability/test-fixtures';
import { GET } from './route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  now: new Date('2027-03-01T12:00:00Z'),
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../server/availability/deps', () => ({
  availabilityDeps: () => ({ prisma: state.prisma, now: () => state.now }),
}));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;
const READ = ['availability:read'];

/** Monday 2027-03-01, 09:00-17:00 Puerto Rico = 13:00Z-21:00Z. */
const RANGE = { from: '2027-03-01T00:00:00Z', to: '2027-03-08T00:00:00Z' };

run('GET /availability (real Postgres)', () => {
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
    await t.query(
      `INSERT INTO availability_rule (id, user_id, kind, weekday, start_minute, end_minute, timezone)
       VALUES ($1, $2, 'WEEKLY', 0, 540, 1020, 'America/Puerto_Rico')`,
      [randomUUID(), WORKER],
    );
  });

  const query = (q: Record<string, string>) => new URLSearchParams(q).toString();
  const read = async (q: Record<string, string>, opts: { tenant?: string; scope?: string[] } = {}) =>
    GET(
      apiRequest('GET', `/availability?${query(q)}`, {
        headers: await authFor(keys, 'manager-user', opts.scope ?? READ, opts.tenant),
      }),
      noParams(),
    );
  const base = (over: Record<string, string> = {}) => ({ userId: WORKER, restaurantId: R1, ...RANGE, ...over });

  const share = (restaurantId: string) =>
    t.query(`INSERT INTO availability_share (user_id, restaurant_id) VALUES ($1, $2)`, [WORKER, restaurantId]);

  it('401 without a token, 403 with the wrong scope', async () => {
    expect((await GET(apiRequest('GET', `/availability?${query(base())}`), noParams())).status).toBe(401);
    await expectProblem(await read(base(), { scope: ['shifts:read'] }), 403, 'FORBIDDEN');
  });

  it('a token for another restaurant (or none) is 403 FORBIDDEN_TENANT, checked before sharing', async () => {
    await share(R1);
    await expectProblem(await read(base(), { tenant: R2 }), 403, 'FORBIDDEN_TENANT');
    await expectProblem(await read(base()), 403, 'FORBIDDEN_TENANT');
  });

  it('a person who has not shared with the restaurant is 403 FORBIDDEN', async () => {
    await share(R2); // shared with another restaurant only
    await expectProblem(await read(base(), { tenant: R1 }), 403, 'FORBIDDEN');
  });

  it('returns the rule windows when shared; freeOnly=false is the same as omitting it', async () => {
    await share(R1);
    const expected = { windows: [{ startAt: '2027-03-01T13:00:00.000Z', endAt: '2027-03-01T21:00:00.000Z' }] };
    for (const q of [base(), base({ freeOnly: 'false' })]) {
      const res = await read(q, { tenant: R1 });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(expected);
    }
  });

  it('freeOnly subtracts SHIFT, live RESERVED and IMPORTED_BUSY, but not an expired RESERVED', async () => {
    await share(R1);
    await insertBlock(t, { kind: 'SHIFT', start: '2027-03-01T14:00:00Z', end: '2027-03-01T15:00:00Z' });
    await insertBlock(t, { kind: 'RESERVED', start: '2027-03-01T16:00:00Z', end: '2027-03-01T17:00:00Z' }); // live (2099)
    await insertBlock(t, { kind: 'IMPORTED_BUSY', start: '2027-03-01T18:00:00Z', end: '2027-03-01T19:00:00Z' });
    // Expired 11:00Z, before NOW (12:00Z): its time must stay free.
    await insertBlock(t, {
      kind: 'RESERVED',
      start: '2027-03-01T19:30:00Z',
      end: '2027-03-01T20:30:00Z',
      expires: '2027-03-01T11:00:00Z',
    });
    // Another person's shift does not affect this worker.
    await insertBlock(t, { user: OTHER_WORKER, kind: 'SHIFT', start: '2027-03-01T13:00:00Z', end: '2027-03-01T13:30:00Z' });

    const res = await read(base({ freeOnly: 'true' }), { tenant: R1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      windows: [
        { startAt: '2027-03-01T13:00:00.000Z', endAt: '2027-03-01T14:00:00.000Z' },
        { startAt: '2027-03-01T15:00:00.000Z', endAt: '2027-03-01T16:00:00.000Z' },
        { startAt: '2027-03-01T17:00:00.000Z', endAt: '2027-03-01T18:00:00.000Z' },
        { startAt: '2027-03-01T19:00:00.000Z', endAt: '2027-03-01T21:00:00.000Z' },
      ],
    });
  });

  it('from must be before to, and the range may span at most 62 days', async () => {
    await share(R1);
    await expectProblem(await read(base({ from: RANGE.to, to: RANGE.from }), { tenant: R1 }), 400, 'VALIDATION');
    await expectProblem(await read(base({ to: '2027-05-03T00:00:00Z' }), { tenant: R1 }), 400, 'VALIDATION'); // 63 days
    expect((await read(base({ to: '2027-05-02T00:00:00Z' }), { tenant: R1 })).status).toBe(200); // 62 days
  });
});
