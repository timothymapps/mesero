// T611 blocks routes: 401 without a token, 403 without profile:write, the restaurant side needs postings:write (403
// FORBIDDEN_TENANT), idempotent block (201 then 200), removal by the creating side only.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../test/marketplace-test-db';
import { OWNER, R, W1, W2, resetMarketplace } from '../../../../domain/ratings/test-seed';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/db')>()),
  db: () => state.prisma,
}));

const blocks = await import('./route');
const restaurantBlocks = await import('./restaurant/route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

run('blocks routes (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createMarketplaceTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetMarketplace(t);
  });

  it('401 without a token; 403 without profile:write', async () => {
    const body = { restaurantId: R };
    expect((await blocks.POST(apiRequest('POST', '/blocks', { body }), noParams())).status).toBe(401);
    expect((await blocks.GET(apiRequest('GET', '/blocks?side=worker'), noParams())).status).toBe(401);
    expect((await restaurantBlocks.POST(apiRequest('POST', '/blocks/restaurant', { body: { workerUserId: W1 } }), noParams())).status).toBe(401);
    await expectProblem(
      await blocks.POST(apiRequest('POST', '/blocks', { headers: await authFor(keys, W1, ['ratings:write']), body }), noParams()),
      403,
      'FORBIDDEN',
    );
  });

  it('the worker blocks (201), again (200), lists and removes their own block', async () => {
    const headers = await authFor(keys, W1, ['profile:write']);
    const created = await blocks.POST(apiRequest('POST', '/blocks', { headers, body: { restaurantId: R } }), noParams());
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ userId: W1, restaurantId: R, blockedBy: 'WORKER' });
    const again = await blocks.POST(apiRequest('POST', '/blocks', { headers, body: { restaurantId: R } }), noParams());
    expect(again.status).toBe(200);
    const list = await blocks.GET(apiRequest('GET', '/blocks?side=worker', { headers }), noParams());
    expect(((await list.json()) as unknown[]).length).toBe(1);
    const removed = await blocks.DELETE(apiRequest('DELETE', `/blocks?restaurantId=${R}`, { headers }), noParams());
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ removed: true });
  });

  it('the restaurant blocks a worker only with postings:write for its tenant (403 FORBIDDEN_TENANT otherwise)', async () => {
    await expectProblem(
      await restaurantBlocks.POST(apiRequest('POST', '/blocks/restaurant', { headers: await authFor(keys, OWNER, ['profile:write'], R), body: { workerUserId: W2 } }), noParams()),
      403,
      'FORBIDDEN_TENANT',
    );
    const ok = await restaurantBlocks.POST(
      apiRequest('POST', '/blocks/restaurant', { headers: await authFor(keys, OWNER, ['profile:write', 'postings:write'], R), body: { workerUserId: W2 } }),
      noParams(),
    );
    expect(ok.status).toBe(201);
    expect(await ok.json()).toMatchObject({ userId: W2, restaurantId: R, blockedBy: 'RESTAURANT' });
  });

  it('a worker cannot remove a restaurant-made block (answered as nothing to remove)', async () => {
    await restaurantBlocks.POST(
      apiRequest('POST', '/blocks/restaurant', { headers: await authFor(keys, OWNER, ['profile:write', 'postings:write'], R), body: { workerUserId: W2 } }),
      noParams(),
    );
    const res = await blocks.DELETE(apiRequest('DELETE', `/blocks?restaurantId=${R}`, { headers: await authFor(keys, W2, ['profile:write']) }), noParams());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ removed: false });
  });
});
