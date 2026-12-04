// T611 ratings route: 401 without a token, 403 without ratings:write, the create/edit status codes, parties-only read.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../test/marketplace-test-db';
import { OWNER, R, W1, resetMarketplace, seedMatch, STRANGER } from '../../../../domain/ratings/test-seed';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/db')>()),
  db: () => state.prisma,
}));

const ratings = await import('./route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

run('ratings routes (real Postgres)', () => {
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

  it('401 without a token, 403 without ratings:write', async () => {
    const body = { matchId: '00000000-0000-4000-8000-000000000000', stars: 4 };
    expect((await ratings.POST(apiRequest('POST', '/ratings', { body }), noParams())).status).toBe(401);
    expect((await ratings.GET(apiRequest('GET', '/ratings?matchId=x'), noParams())).status).toBe(401);
    await expectProblem(await ratings.POST(apiRequest('POST', '/ratings', { headers: await authFor(keys, W1, ['profile:write']), body }), noParams()), 403, 'FORBIDDEN');
    await expectProblem(await ratings.GET(apiRequest('GET', '/ratings?matchId=x', { headers: await authFor(keys, W1, ['matches:read']) }), noParams()), 403, 'FORBIDDEN');
  });

  it('the worker creates (201), then edits within 24 h (200); the restaurant rates the same match separately', async () => {
    const { matchId } = await seedMatch(t, { status: 'COMPLETED', workerUserId: W1 });
    const headersW = await authFor(keys, W1, ['ratings:write']);
    const first = await ratings.POST(apiRequest('POST', '/ratings', { headers: headersW, body: { matchId, stars: 3, comment: 'Bien' } }), noParams());
    expect(first.status).toBe(201);
    const created = (await first.json()) as { id: string; raterRole: string; comment: string };
    expect(created).toMatchObject({ raterRole: 'WORKER', comment: 'Bien' });
    const edit = await ratings.POST(apiRequest('POST', '/ratings', { headers: headersW, body: { matchId, stars: 4 } }), noParams());
    expect(edit.status).toBe(200);
    expect(await edit.json()).toMatchObject({ id: created.id, stars: 4 });

    const headersR = await authFor(keys, OWNER, ['ratings:write', 'postings:write'], R);
    const restaurant = await ratings.POST(apiRequest('POST', '/ratings', { headers: headersR, body: { matchId, stars: 5 } }), noParams());
    expect(restaurant.status).toBe(201);
    const list = await ratings.GET(apiRequest('GET', `/ratings?matchId=${matchId}`, { headers: headersW }), noParams());
    expect(list.status).toBe(200);
    expect(((await list.json()) as { raterRole: string }[]).map((r) => r.raterRole)).toEqual(['WORKER', 'RESTAURANT']);
  });

  it('a rating before COMPLETED is 409; a stranger gets 404 on create and on list', async () => {
    const { matchId } = await seedMatch(t, { status: 'CONFIRMED', workerUserId: W1 });
    await expectProblem(
      await ratings.POST(apiRequest('POST', '/ratings', { headers: await authFor(keys, W1, ['ratings:write']), body: { matchId, stars: 3 } }), noParams()),
      409,
      'CONFLICT',
    );
    const done = await seedMatch(t, { status: 'COMPLETED', workerUserId: W1 });
    const stranger = await authFor(keys, STRANGER, ['ratings:write']);
    await expectProblem(await ratings.POST(apiRequest('POST', '/ratings', { headers: stranger, body: { matchId: done.matchId, stars: 3 } }), noParams()), 404, 'NOT_FOUND');
    await expectProblem(await ratings.GET(apiRequest('GET', `/ratings?matchId=${done.matchId}`, { headers: stranger }), noParams()), 404, 'NOT_FOUND');
  });

  it('a bad body is a 400 VALIDATION', async () => {
    const { matchId } = await seedMatch(t, { status: 'COMPLETED', workerUserId: W1 });
    await expectProblem(
      await ratings.POST(apiRequest('POST', '/ratings', { headers: await authFor(keys, W1, ['ratings:write']), body: { matchId, stars: 9 } }), noParams()),
      400,
      'VALIDATION',
    );
  });
});
