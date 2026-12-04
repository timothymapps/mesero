// T1000 on real Postgres: PATCH /positions/{id} renames and archives/restores; GET hides archived rows
// unless includeArchived=true; other restaurants' positions are 404; a rename onto a duplicate is 409.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../../generated/prisma/client';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../../../../test/workforce-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, withId, type TestKeys } from '../../../../../test/http-fixtures';
import { GET, POST } from '../route';
import { PATCH } from './route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../lib/deps', () => ({ shiftDeps: () => ({ prisma: state.prisma }) }));

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const USER = '00000000-0000-4000-8000-0000000000d1';
const WRITE = ['shifts:read', 'shifts:write'];
const READ = ['shifts:read'];

type Pos = { id: string; restaurantId: string; code: string; name: string; archived: boolean };

run('PATCH /positions/{id} (real Postgres)', () => {
  let t: WorkforceTestDb;
  let keys: TestKeys;

  const create = async (restaurantId: string, code: string, name: string): Promise<Pos> => {
    const res = await POST(
      apiRequest('POST', '/positions', { headers: await authFor(keys, USER, WRITE, restaurantId), body: { restaurantId, code, name } }),
      noParams(),
    );
    expect(res.status).toBe(201);
    return (await res.json()) as Pos;
  };
  const patch = async (id: string, body: unknown, scopes = WRITE, tenant = R) =>
    PATCH(apiRequest('PATCH', `/positions/${id}`, { headers: await authFor(keys, USER, scopes, tenant), body }), withId(id));
  const list = async (query = '') => {
    const res = await GET(apiRequest('GET', `/positions?restaurantId=${R}${query}`, { headers: await authFor(keys, USER, READ, R) }), noParams());
    expect(res.status).toBe(200);
    return ((await res.json()) as { items: Pos[] }).items;
  };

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

  it('new positions are not archived; rename returns the updated position', async () => {
    const p = await create(R, 'SERVER', 'Mesero');
    expect(p.archived).toBe(false);
    const res = await patch(p.id, { name: '  Mesero de terraza  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: p.id, restaurantId: R, code: 'SERVER', name: 'Mesero de terraza', archived: false });
  });

  it('archive hides it from the default list; includeArchived=true shows it; restore brings it back', async () => {
    const a = await create(R, 'SERVER', 'Mesero');
    const b = await create(R, 'BARTENDER', 'Barra');
    const archived = await patch(a.id, { archived: true });
    expect(archived.status).toBe(200);
    expect(((await archived.json()) as Pos).archived).toBe(true);

    expect((await list()).map((p) => p.id)).toEqual([b.id]);
    expect((await list('&includeArchived=false')).map((p) => p.id)).toEqual([b.id]);
    const all = await list('&includeArchived=true');
    expect(all.map((p) => [p.id, p.archived])).toEqual([
      [a.id, true],
      [b.id, false],
    ]);

    // Archiving again keeps the original timestamp.
    const archivedAt = async () =>
      ((await t.query('SELECT archived_at FROM position WHERE id = $1', [a.id])).rows[0] as { archived_at: Date }).archived_at.getTime();
    const first = await archivedAt();
    expect((await patch(a.id, { archived: true })).status).toBe(200);
    expect(await archivedAt()).toBe(first);

    const restored = await patch(a.id, { archived: false });
    expect(((await restored.json()) as Pos).archived).toBe(false);
    expect((await list()).map((p) => p.id)).toEqual([a.id, b.id]);
  });

  it('409 CONFLICT when a rename collides with the same code + name', async () => {
    await create(R, 'COOK', 'Cocina');
    const other = await create(R, 'COOK', 'Parrilla');
    await expectProblem(await patch(other.id, { name: 'Cocina' }), 409, 'CONFLICT');
    // Same name under a different code is allowed.
    const host = await create(R, 'HOST', 'Host');
    expect((await patch(host.id, { name: 'Cocina' })).status).toBe(200);
  });

  it("404 NOT_FOUND for another restaurant's position or an unknown id; the row is unchanged", async () => {
    const theirs = await create(R2, 'SERVER', 'Mesero');
    await expectProblem(await patch(theirs.id, { archived: true }), 404, 'NOT_FOUND');
    await expectProblem(await patch(theirs.id, { name: 'Robado' }), 404, 'NOT_FOUND');
    await expectProblem(await patch('00000000-0000-4000-8000-0000000000ff', { name: 'X' }), 404, 'NOT_FOUND');
    const rows = (await t.query('SELECT label, archived_at FROM position WHERE id = $1', [theirs.id])).rows;
    expect(rows).toEqual([{ label: 'Mesero', archived_at: null }]);
  });

  it('400 VALIDATION for an empty body, a blank name or unknown fields', async () => {
    const p = await create(R, 'SERVER', 'Mesero');
    await expectProblem(await patch(p.id, {}), 400, 'VALIDATION');
    await expectProblem(await patch(p.id, { name: '   ' }), 400, 'VALIDATION');
    await expectProblem(await patch(p.id, { code: 'COOK' }), 400, 'VALIDATION');
    await expectProblem(await patch(p.id, { name: 'x'.repeat(61) }), 400, 'VALIDATION');
  });

  it('403 FORBIDDEN without shifts:write', async () => {
    const p = await create(R, 'SERVER', 'Mesero');
    await expectProblem(await patch(p.id, { archived: true }, READ), 403, 'FORBIDDEN');
  });
});
