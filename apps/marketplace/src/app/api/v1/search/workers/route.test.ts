// Worker search route (T604): auth, scopes, tenant, validation, the 200 shape and the 30-per-minute limit, on real
// Postgres when MARKETPLACE_TEST_DATABASE_URL is set.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/db')>()),
  db: () => state.prisma,
}));

const { GET } = await import('./route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000b1';
const R_OTHER = '00000000-0000-4000-8000-0000000000b2';
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const WORKER = '00000000-0000-4000-8000-0000000000c2';
const SEARCH_SCOPE = ['search:read'];
const ctxNone = noParams();

const url = (restaurantId = R, extra = '') => `/search/workers?restaurantId=${restaurantId}${extra}`;

run('GET /api/v1/search/workers', () => {
  let t: MarketplaceTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createMarketplaceTestDb();
    state.prisma = t.prisma;
    await t.query(
      `INSERT INTO worker_profile (user_id, first_name, last_initial, positions, town_codes, discoverable, phone_verified, rating_count, updated_at)
       VALUES ($1, 'Ana', 'R', ARRAY['SERVER']::"PositionCode"[], ARRAY['SAN_JUAN'], true, true, 0, now())`,
      [WORKER],
    );
  });
  afterAll(async () => {
    await t?.close();
  });

  const get = async (path: string, tenant: string | null = R, scopes = SEARCH_SCOPE, actor = OWNER) => {
    const headers = await authFor(keys, actor, scopes, tenant ?? undefined);
    return GET(apiRequest('GET', path, { headers }), ctxNone);
  };

  it('401 without a token', async () => {
    await expectProblem(await GET(apiRequest('GET', url()), ctxNone), 401, 'UNAUTHENTICATED');
  });

  it('403 without the search:read scope', async () => {
    await expectProblem(await get(url(), R, ['profile:read']), 403, 'FORBIDDEN');
  });

  it('403 FORBIDDEN_TENANT when the token has no tenant or another restaurant', async () => {
    await expectProblem(await get(url(), null), 403, 'FORBIDDEN_TENANT');
    await expectProblem(await get(url(R_OTHER), R), 403, 'FORBIDDEN_TENANT');
  });

  it('400 VALIDATION when restaurantId is missing or a filter is malformed', async () => {
    await expectProblem(await get('/search/workers', R), 400, 'VALIDATION');
    await expectProblem(await get(url(R, '&minRating=9')), 400, 'VALIDATION');
  });

  it('200 with the worker card shape, and no contact data', async () => {
    const res = await get(url());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { items: Record<string, unknown>[]; nextCursor: string | null };
    expect(body.nextCursor).toBeNull();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ userId: WORKER, firstName: 'Ana', lastInitial: 'R', phoneVerified: true });
    expect('availability' in body.items[0]!).toBe(false);
    expect(Object.keys(body.items[0]!).join(' ')).not.toMatch(/phone(?!Verified)|email|surname|lastName|bio|minHourly|maxHours/i);
  });

  it('31st search within a minute is 429 RATE_LIMITED with Retry-After', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-03-05T12:00:10.000Z'));
    try {
      const actor = '00000000-0000-4000-8000-0000000000d9';
      for (let i = 0; i < 30; i++) {
        expect((await get(url(), R, SEARCH_SCOPE, actor)).status).toBe(200);
      }
      const limited = await get(url(), R, SEARCH_SCOPE, actor);
      await expectProblem(limited, 429, 'RATE_LIMITED');
      const retry = Number(limited.headers.get('retry-after'));
      expect(retry).toBeGreaterThan(0);
      expect(retry).toBeLessThanOrEqual(60);
    } finally {
      vi.useRealTimers();
    }
  });
});
