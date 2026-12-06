// Time off (T304) on real Postgres: staff request, scoped lists, manager decisions, self-decision and tenant checks.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../../../test/workforce-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, withId, type TestKeys } from '../../../../test/http-fixtures';
import { GET, POST } from './route';
import { POST as decisionPOST } from './[id]/decision/route';
import { POST as cancelPOST } from './[id]/cancel/route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/deps', () => ({ shiftDeps: () => ({ prisma: state.prisma }) }));

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const ANA = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const BEN = { staffId: '00000000-0000-4000-8000-0000000000b2', userId: '00000000-0000-4000-8000-0000000000e2' };
const MGR = { staffId: '00000000-0000-4000-8000-0000000000b3', userId: '00000000-0000-4000-8000-0000000000e3' };
const NOSTAFF = '00000000-0000-4000-8000-0000000000e9';
const READ = ['shifts:read'];
const WRITE = ['shifts:read', 'shifts:write'];
const OFF = { startAt: '2027-02-01T00:00:00.000Z', endAt: '2027-02-03T00:00:00.000Z', reason: 'trip' };

interface TimeOffJson {
  id: string;
  staffId: string;
  status: string;
}

run('time off routes (real Postgres)', () => {
  let t: WorkforceTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createWorkforceTestDb();
    state.prisma = t.prisma;
    for (const [s, name] of [
      [ANA, 'Ana Ruiz'],
      [BEN, 'Ben Soto'],
      [MGR, 'Mía Vega'],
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
    await t.query('DELETE FROM time_off_request');
  });

  const create = async (userId: string, body: Record<string, unknown> = {}) =>
    POST(
      apiRequest('POST', '/time-off', { headers: await authFor(keys, userId, READ, R), body: { restaurantId: R, ...OFF, ...body } }),
      noParams(),
    );

  const decide = async (userId: string, id: string, decision: 'APPROVED' | 'DENIED', scope = WRITE, tenant = R) =>
    decisionPOST(
      apiRequest('POST', `/time-off/${id}/decision`, { headers: await authFor(keys, userId, scope, tenant), body: { decision } }),
      withId(id),
    );

  it('staff creates a PENDING request for their own staff row (201)', async () => {
    const res = await create(ANA.userId);
    expect(res.status).toBe(201);
    const body = (await res.json()) as TimeOffJson & { reason: string };
    expect(body).toMatchObject({ staffId: ANA.staffId, status: 'PENDING', reason: 'trip' });
  });

  it('staff list shows only their own requests; manager list shows all', async () => {
    await create(ANA.userId);
    await create(BEN.userId);

    const staffList = await GET(apiRequest('GET', `/time-off?restaurantId=${R}`, { headers: await authFor(keys, ANA.userId, READ, R) }), noParams());
    const own = ((await staffList.json()) as { items: TimeOffJson[] }).items;
    expect(own.map((i) => i.staffId)).toEqual([ANA.staffId]);

    const mgrList = await GET(apiRequest('GET', `/time-off?restaurantId=${R}`, { headers: await authFor(keys, MGR.userId, WRITE, R) }), noParams());
    const all = ((await mgrList.json()) as { items: TimeOffJson[] }).items;
    expect(all.map((i) => i.staffId).sort()).toEqual([ANA.staffId, BEN.staffId].sort());
  });

  it('from/to keep only requests that overlap the range, with the status filter (T1600)', async () => {
    await create(ANA.userId); // Feb 1-3
    await create(BEN.userId, { startAt: '2027-02-10T00:00:00.000Z', endAt: '2027-02-11T00:00:00.000Z' });
    const list = async (q: string) => {
      const res = await GET(
        apiRequest('GET', `/time-off?restaurantId=${R}&${q}`, { headers: await authFor(keys, MGR.userId, WRITE, R) }),
        noParams(),
      );
      expect(res.status).toBe(200);
      return ((await res.json()) as { items: TimeOffJson[] }).items.map((i) => i.staffId);
    };
    expect(await list('from=2027-02-02T12:00:00.000Z&to=2027-02-09T00:00:00.000Z')).toEqual([ANA.staffId]);
    expect(await list('from=2027-02-03T00:00:00.000Z&to=2027-02-10T00:00:00.000Z')).toEqual([]); // both edges touch only
    expect(await list('from=2027-01-01T00:00:00.000Z&to=2027-03-01T00:00:00.000Z')).toHaveLength(2);
    expect(await list('status=APPROVED&from=2027-01-01T00:00:00.000Z&to=2027-03-01T00:00:00.000Z')).toEqual([]);
  });

  it('a manager approves; deciding again is 409; approval records the decider', async () => {
    const id = ((await (await create(ANA.userId)).json()) as TimeOffJson).id;
    const ok = await decide(MGR.userId, id, 'APPROVED');
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ id, status: 'APPROVED' });
    const row = await t.query('SELECT decided_by FROM time_off_request WHERE id = $1', [id]);
    expect(row.rows[0]).toMatchObject({ decided_by: MGR.userId });

    await expectProblem(await decide(MGR.userId, id, 'DENIED'), 409, 'CONFLICT');
  });

  it('a manager cannot decide their own request (403 SELF_DECISION)', async () => {
    const id = ((await (await create(MGR.userId)).json()) as TimeOffJson).id;
    await expectProblem(await decide(MGR.userId, id, 'APPROVED'), 403, 'SELF_DECISION');
  });

  it('another restaurant\'s request is 404 NOT_FOUND', async () => {
    const id = randomUUID();
    await t.query(
      `INSERT INTO time_off_request (id, restaurant_id, staff_id, start_at, end_at) VALUES ($1, $2, $3, $4, $5)`,
      [id, R2, 'other-staff', OFF.startAt, OFF.endAt],
    );
    await expectProblem(await decide(MGR.userId, id, 'APPROVED'), 404, 'NOT_FOUND');
  });

  it('a staff-only token cannot decide (403 FORBIDDEN by scope)', async () => {
    const id = ((await (await create(ANA.userId)).json()) as TimeOffJson).id;
    await expectProblem(await decide(BEN.userId, id, 'APPROVED', READ), 403, 'FORBIDDEN');
  });

  const cancel = async (userId: string, id: string, tenant = R) =>
    cancelPOST(apiRequest('POST', `/time-off/${id}/cancel`, { headers: await authFor(keys, userId, READ, tenant) }), withId(id));

  it('T1505: the requester cancels a pending request; again is 200; a decided one is 409', async () => {
    const id = ((await (await create(ANA.userId)).json()) as TimeOffJson).id;
    const res = await cancel(ANA.userId, id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, status: 'CANCELLED' });
    expect((await cancel(ANA.userId, id)).status).toBe(200);

    const decided = ((await (await create(ANA.userId)).json()) as TimeOffJson).id;
    await decide(MGR.userId, decided, 'APPROVED');
    await expectProblem(await cancel(ANA.userId, decided), 409, 'CONFLICT');
  });

  it('T1505: someone else cannot cancel it (404), nor another restaurant\'s token (404)', async () => {
    const id = ((await (await create(ANA.userId)).json()) as TimeOffJson).id;
    await expectProblem(await cancel(BEN.userId, id), 404, 'NOT_FOUND');
    await expectProblem(await cancel(MGR.userId, id), 404, 'NOT_FOUND');
    await expectProblem(await cancel(ANA.userId, id, R2), 404, 'NOT_FOUND');
    const row = await t.query('SELECT status FROM time_off_request WHERE id = $1', [id]);
    expect(row.rows[0]).toEqual({ status: 'PENDING' });
  });

  it('a user without an ACTIVE staff row cannot create (422) and a foreign restaurant is 403', async () => {
    await expectProblem(await create(NOSTAFF), 422, 'UNPROCESSABLE');
    const res = await POST(
      apiRequest('POST', '/time-off', { headers: await authFor(keys, ANA.userId, READ, R), body: { restaurantId: R2, ...OFF } }),
      noParams(),
    );
    await expectProblem(res, 403, 'FORBIDDEN_TENANT');
  });
});
