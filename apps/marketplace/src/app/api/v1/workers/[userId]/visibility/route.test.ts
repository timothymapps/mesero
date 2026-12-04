// GET /workers/{userId}/visibility (T1104): may the token's restaurant see the worker's card (and photo)? Auth, scope,
// tenant and every rule of canRestaurantSeeWorker, on real Postgres when MARKETPLACE_TEST_DATABASE_URL is set.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { R, R2, OWNER, W1, W2, resetMarketplace, seedMatch, seedOffer, seedPosting } from '../../../../../../domain/ratings/test-seed';
import { apiRequest, authFor, expectProblem, makeKeys } from '../../../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../../lib/db')>()),
  db: () => state.prisma,
}));

const { GET } = await import('./route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;
const SCOPE = ['search:read'];
const HIDDEN = '00000000-0000-4000-8000-0000000000e3';

run('GET /api/v1/workers/{userId}/visibility', () => {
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
    // A worker who is not discoverable: only a restaurant they dealt with may see them.
    await t.query(
      `INSERT INTO worker_profile (user_id, first_name, last_initial, positions, town_codes, preferred_days, preferred_bands, discoverable, updated_at)
       VALUES ($1, 'Oculta', 'X', '{SERVER}', '{SAN_JUAN}', '{}', '{}', false, now())`,
      [HIDDEN],
    );
  });

  const call = async (worker: string, restaurantId: string, tenant: string | null = restaurantId, scopes = SCOPE) => {
    const headers = await authFor(keys, OWNER, scopes, tenant ?? undefined);
    const req = apiRequest('GET', `/workers/${worker}/visibility?restaurantId=${restaurantId}`, { headers });
    return GET(req, { params: Promise.resolve({ userId: worker }) });
  };
  const visible = async (worker: string, restaurantId = R) => {
    const res = await call(worker, restaurantId);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(['visible']);
    return body.visible;
  };

  it('401 without a token, 403 without search:read', async () => {
    const req = apiRequest('GET', `/workers/${W1}/visibility?restaurantId=${R}`);
    await expectProblem(await GET(req, { params: Promise.resolve({ userId: W1 }) }), 401, 'UNAUTHENTICATED');
    await expectProblem(await call(W1, R, R, ['profile:read']), 403, 'FORBIDDEN');
  });

  it('403 FORBIDDEN_TENANT when the token is for another restaurant or has none', async () => {
    await expectProblem(await call(W1, R, R2), 403, 'FORBIDDEN_TENANT');
    await expectProblem(await call(W1, R, null), 403, 'FORBIDDEN_TENANT');
  });

  it('400 VALIDATION without restaurantId', async () => {
    const headers = await authFor(keys, OWNER, SCOPE, R);
    const res = await GET(apiRequest('GET', `/workers/${W1}/visibility`, { headers }), { params: Promise.resolve({ userId: W1 }) });
    await expectProblem(res, 400, 'VALIDATION');
  });

  it('a discoverable worker is visible; a block either way hides them', async () => {
    expect(await visible(W1)).toBe(true);
    await t.query(`INSERT INTO block (user_id, restaurant_id, blocked_by) VALUES ($1, $2, 'WORKER')`, [W1, R]);
    expect(await visible(W1)).toBe(false);
    expect(await visible(W1, R2)).toBe(true);
  });

  it('a non-discoverable worker is hidden from everyone except a restaurant with an offer, application or match', async () => {
    expect(await visible(HIDDEN)).toBe(false);
    const postingId = await seedPosting(t, R);
    await seedOffer(t, { postingId, workerUserId: HIDDEN, kind: 'APPLICATION', status: 'APPLIED' });
    expect(await visible(HIDDEN)).toBe(true);
    expect(await visible(HIDDEN, R2)).toBe(false);
  });

  it('a match (any status) counts as a relation', async () => {
    await t.query(`UPDATE worker_profile SET discoverable = false WHERE user_id = $1`, [W2]);
    expect(await visible(W2, R2)).toBe(false);
    await seedMatch(t, { workerUserId: W2, restaurantId: R2, status: 'CANCELLED' });
    expect(await visible(W2, R2)).toBe(true);
  });

  it('an unknown worker is not visible', async () => {
    expect(await visible('00000000-0000-4000-8000-00000000ffff')).toBe(false);
  });
});
