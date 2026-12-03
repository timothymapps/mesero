// Positions (T304) on real Postgres: list/create, duplicate → 409, tenant and scope checks.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../../../test/workforce-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import { GET, POST } from './route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/deps', () => ({ shiftDeps: () => ({ prisma: state.prisma }) }));

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const USER = '00000000-0000-4000-8000-0000000000d1';
const WRITE = ['shifts:read', 'shifts:write'];
const READ = ['shifts:read'];

run('positions routes (real Postgres)', () => {
  let t: WorkforceTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createWorkforceTestDb();
    state.prisma = t.prisma;
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.query('DELETE FROM position');
  });

  it('creates a position (201) and lists it with name mapped from label', async () => {
    const created = await POST(
      apiRequest('POST', '/positions', { headers: await authFor(keys, USER, WRITE, R), body: { restaurantId: R, code: 'SERVER', name: 'Mesero' } }),
      noParams(),
    );
    expect(created.status).toBe(201);
    const body = (await created.json()) as { id: string; name: string; code: string; restaurantId: string };
    expect(body).toMatchObject({ name: 'Mesero', code: 'SERVER', restaurantId: R });
    expect(body.id).toBeTruthy();

    await POST(
      apiRequest('POST', '/positions', { headers: await authFor(keys, USER, WRITE, R), body: { restaurantId: R, code: 'BARTENDER', name: 'Barra' } }),
      noParams(),
    );
    const list = await GET(apiRequest('GET', `/positions?restaurantId=${R}`, { headers: await authFor(keys, USER, READ, R) }), noParams());
    expect(list.status).toBe(200);
    const { items } = (await list.json()) as { items: { code: string; name: string }[] };
    expect(items.map((i) => [i.code, i.name])).toEqual([
      ['SERVER', 'Mesero'],
      ['BARTENDER', 'Barra'],
    ]);
  });

  it('409 CONFLICT for a duplicate (restaurant, code, name)', async () => {
    const body = { restaurantId: R, code: 'COOK', name: 'Cocina' };
    const first = await POST(apiRequest('POST', '/positions', { headers: await authFor(keys, USER, WRITE, R), body }), noParams());
    expect(first.status).toBe(201);
    const dup = await POST(apiRequest('POST', '/positions', { headers: await authFor(keys, USER, WRITE, R), body }), noParams());
    await expectProblem(dup, 409, 'CONFLICT');
  });

  it('403 FORBIDDEN_TENANT for another restaurant (list and create)', async () => {
    const list = await GET(apiRequest('GET', `/positions?restaurantId=${R2}`, { headers: await authFor(keys, USER, READ, R) }), noParams());
    await expectProblem(list, 403, 'FORBIDDEN_TENANT');
    const create = await POST(
      apiRequest('POST', '/positions', { headers: await authFor(keys, USER, WRITE, R), body: { restaurantId: R2, code: 'HOST', name: 'Host' } }),
      noParams(),
    );
    await expectProblem(create, 403, 'FORBIDDEN_TENANT');
  });

  it('403 FORBIDDEN for a staff-only token creating a position', async () => {
    const res = await POST(
      apiRequest('POST', '/positions', { headers: await authFor(keys, USER, READ, R), body: { restaurantId: R, code: 'HOST', name: 'Host' } }),
      noParams(),
    );
    await expectProblem(res, 403, 'FORBIDDEN');
  });
});
