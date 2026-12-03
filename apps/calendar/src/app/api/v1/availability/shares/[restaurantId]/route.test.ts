// PUT/DELETE /availability/shares/{restaurantId} on real Postgres: idempotent 204s, UUID validation, outbox versions.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../../../generated/prisma/client';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../../../../../../test/calendar-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, type TestKeys } from '../../../../../../test/http-fixtures';
import { NOW, R1, R2, WORKER, outboxRows, resetAvailabilityTables, rowAt } from '../../../../../../server/availability/test-fixtures';
import { DELETE, PUT } from './route';
import { GET as getMe, PUT as putMe } from '../../me/route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  now: new Date('2027-03-01T12:00:00Z'),
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../../server/availability/deps', () => ({
  availabilityDeps: () => ({ prisma: state.prisma, now: () => state.now }),
}));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;
const WRITE = ['availability:write'];
const READ = ['availability:read'];
const params = (restaurantId: string) => ({ params: Promise.resolve({ restaurantId }) });

run('availability/shares routes (real Postgres)', () => {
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

  const share = async (restaurantId: string, scope = WRITE) =>
    PUT(apiRequest('PUT', `/availability/shares/${restaurantId}`, { headers: await authFor(keys, WORKER, scope) }), params(restaurantId));
  const unshare = async (restaurantId: string, scope = WRITE) =>
    DELETE(apiRequest('DELETE', `/availability/shares/${restaurantId}`, { headers: await authFor(keys, WORKER, scope) }), params(restaurantId));
  const sharedWith = async () => {
    const res = await getMe(apiRequest('GET', '/availability/me', { headers: await authFor(keys, WORKER, READ) }), {
      params: Promise.resolve({}),
    });
    return ((await res.json()) as { sharedWith: string[] }).sharedWith;
  };

  it('401 without a token, 403 with the wrong scope', async () => {
    expect((await PUT(apiRequest('PUT', `/availability/shares/${R1}`), params(R1))).status).toBe(401);
    await expectProblem(await share(R1, READ), 403, 'FORBIDDEN');
    await expectProblem(await unshare(R1, READ), 403, 'FORBIDDEN');
  });

  it('a non-UUID restaurantId is 400 VALIDATION', async () => {
    await expectProblem(await share('not-a-uuid'), 400, 'VALIDATION');
    await expectProblem(await unshare('not-a-uuid'), 400, 'VALIDATION');
  });

  it('share and unshare are idempotent (204 each time) and show up in sharedWith', async () => {
    expect((await share(R1)).status).toBe(204);
    expect((await share(R1)).status).toBe(204);
    expect((await share(R2)).status).toBe(204);
    expect(await sharedWith()).toEqual([R1, R2].sort());

    expect((await unshare(R1)).status).toBe(204);
    expect((await unshare(R1)).status).toBe(204);
    expect(await sharedWith()).toEqual([R2]);
    expect((await unshare('00000000-0000-4000-8000-0000000000a9')).status).toBe(204);
  });

  it('every change writes one outbox row with aggregateVersion 1, 2, 3, ...', async () => {
    expect((await putMe(apiRequest('PUT', '/availability/me', {
      headers: await authFor(keys, WORKER, WRITE),
      body: { rules: [{ kind: 'WEEKLY', weekday: 2, startMinute: 0, endMinute: 60 }] },
    }), { params: Promise.resolve({}) })).status).toBe(200);
    await share(R1);
    await share(R1); // no change, still emits
    await unshare(R1);
    await unshare(R1);

    const rows = await outboxRows(t);
    expect(rows.map((r) => r.aggregate_version)).toEqual([1, 2, 3, 4, 5]);
    expect(rows.every((r) => r.type === 'calendar.availability.updated' && r.aggregate_id === WORKER)).toBe(true);
    expect(rows.map((r) => r.payload.sharedWith)).toEqual([[], [R1], [R1], [], []]);
    // Windows are the rule only: Wednesdays 00:00-01:00 Puerto Rico are 04:00Z-05:00Z.
    expect(rowAt(rows, 4).payload.windows[0]).toEqual({ startAt: '2027-03-03T04:00:00.000Z', endAt: '2027-03-03T05:00:00.000Z' });
  });
});
