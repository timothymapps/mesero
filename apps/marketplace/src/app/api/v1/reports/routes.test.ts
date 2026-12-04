// T611 reports route: 401 without a token, 403 without profile:write, exactly one target (400), self (422), 201 reply.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../test/marketplace-test-db';
import { R, W1, W2, resetMarketplace } from '../../../../domain/ratings/test-seed';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/db')>()),
  db: () => state.prisma,
}));

const reports = await import('./route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

run('reports route (real Postgres)', () => {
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
    const body = { subjectUserId: W2, reason: 'x' };
    expect((await reports.POST(apiRequest('POST', '/reports', { body }), noParams())).status).toBe(401);
    await expectProblem(await reports.POST(apiRequest('POST', '/reports', { headers: await authFor(keys, W1, ['ratings:write']), body }), noParams()), 403, 'FORBIDDEN');
  });

  it('201 with { id, createdAt } for one target; 400 for two targets; 422 for a self-report', async () => {
    const headers = await authFor(keys, W1, ['profile:write']);
    const ok = await reports.POST(apiRequest('POST', '/reports', { headers, body: { restaurantId: R, reason: ' Llegó tarde a pagar ' } }), noParams());
    expect(ok.status).toBe(201);
    const body = (await ok.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['createdAt', 'id']);
    await expectProblem(
      await reports.POST(apiRequest('POST', '/reports', { headers, body: { subjectUserId: W2, restaurantId: R, reason: 'x' } }), noParams()),
      400,
      'VALIDATION',
    );
    await expectProblem(await reports.POST(apiRequest('POST', '/reports', { headers, body: { subjectUserId: W1, reason: 'yo' } }), noParams()), 422, 'UNPROCESSABLE');
  });
});
