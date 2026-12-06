// T607 routes on real Postgres: the public gig board works signed-out, honours the feature flag and the per-IP
// limit, and is publicly cacheable; owner posting routes need postings:* and the restaurant as token tenant; the
// expire cron fails closed without CRON_SECRET.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, withId } from '../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({
  publicKeys: {} as Record<string, string>,
  prisma: undefined as unknown,
  flag: true,
  perMinute: 3,
}));
vi.mock('../../../lib/env', () => ({
  env: () => ({
    SERVICE_PUBLIC_KEYS: state.publicKeys,
    FEATURE_PUBLIC_GIG_BOARD: state.flag,
    GIGS_RATE_LIMIT_PER_IP_MINUTE: state.perMinute,
    MIN_HOURLY_RATE_CENTS: 1000,
    CRON_SECRET: 'cron-test-secret',
  }),
}));
vi.mock('../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/db')>()),
  db: () => state.prisma,
}));

const gigs = await import('./gigs/route');
const gig = await import('./gigs/[id]/route');
const postings = await import('./postings/route');
const posting = await import('./postings/[id]/route');
const fromShift = await import('./postings/from-shift/route');
const expire = await import('../internal/postings/expire/route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;
const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const U = '00000000-0000-4000-8000-0000000000d1';

run('posting and gig routes (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;
  let gigId: string;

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
    state.flag = true;
    state.perMinute = 3;
    await t.query('DELETE FROM posting; DELETE FROM restaurant_public; DELETE FROM rate_limit_bucket');
    await t.query(
      `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, is_listed, version, updated_at)
       VALUES ($1, 'La Placita', 'la-placita', 'SAN_JUAN', 'NONE', true, 1, now())`,
      [R],
    );
    gigId = randomUUID();
    await t.query(
      `INSERT INTO posting (id, restaurant_id, shift_id, position_code, start_at, end_at, hourly_rate_cents, tip_policy)
       VALUES ($1, $2, $3, 'BARTENDER', now() + interval '2 days', now() + interval '2 days 6 hours', 1600, 'NONE')`,
      [gigId, R, randomUUID()],
    );
  });

  const publicReq = (path: string, ip = '203.0.113.7') =>
    new Request(`http://marketplace.test/api/v1${path}`, { headers: { 'x-forwarded-for': `${ip}, 10.0.0.1` } });

  describe('GET /gigs (public)', () => {
    it('works without a token, is publicly cacheable and shows rate and tip policy', async () => {
      const res = await gigs.GET(publicReq('/gigs'));
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('public, max-age=30, s-maxage=30');
      const body = (await res.json()) as { id: string; hourlyRateCents: number; tipPolicy: string; estimatedPayCents: number }[];
      expect(body).toEqual([expect.objectContaining({ id: gigId, hourlyRateCents: 1600, tipPolicy: 'NONE', estimatedPayCents: 9600 })]);
      const one = await gig.GET(publicReq(`/gigs/${gigId}`), withId(gigId));
      expect(one.status).toBe(200);
      await expectProblem(await gig.GET(publicReq('/gigs/x'), withId(randomUUID())), 404, 'NOT_FOUND');
    });

    it('per-IP limit → 429 RATE_LIMITED with Retry-After; another IP is unaffected', async () => {
      for (let i = 0; i < 3; i++) expect((await gigs.GET(publicReq('/gigs'))).status).toBe(200);
      const limited = await gigs.GET(publicReq('/gigs'));
      await expectProblem(limited, 429, 'RATE_LIMITED');
      expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
      expect((await gigs.GET(publicReq('/gigs', '198.51.100.9'))).status).toBe(200);
      const keysStored = (await t.query('SELECT key FROM rate_limit_bucket')).rows.map((r: { key: string }) => r.key).join(' ');
      expect(keysStored).not.toContain('203.0.113.7');
    });

    it('404 when the feature flag is off; 400 on a bad filter', async () => {
      await expectProblem(await gigs.GET(publicReq('/gigs?townCode=NOWHERE')), 400, 'VALIDATION');
      state.flag = false;
      await expectProblem(await gigs.GET(publicReq('/gigs')), 404, 'NOT_FOUND');
    });
  });

  describe('owner postings', () => {
    it('401 without a token, 403 without the scope, 403 FORBIDDEN_TENANT for another restaurant', async () => {
      expect((await postings.GET(apiRequest('GET', `/postings?restaurantId=${R}`), noParams())).status).toBe(401);
      await expectProblem(
        await postings.GET(apiRequest('GET', `/postings?restaurantId=${R}`, { headers: await authFor(keys, U, ['search:read'], R) }), noParams()),
        403,
        'FORBIDDEN',
      );
      await expectProblem(
        await postings.GET(apiRequest('GET', `/postings?restaurantId=${R}`, { headers: await authFor(keys, U, ['postings:read'], R2) }), noParams()),
        403,
        'FORBIDDEN_TENANT',
      );
      const ok = await postings.GET(apiRequest('GET', `/postings?restaurantId=${R}`, { headers: await authFor(keys, U, ['postings:read'], R) }), noParams());
      expect(ok.status).toBe(200);
      expect(((await ok.json()) as unknown[]).length).toBe(1);
    });

    it('POST without Workforce configured → 503 UNAVAILABLE and nothing is created', async () => {
      const res = await postings.POST(
        apiRequest('POST', '/postings', {
          headers: { ...(await authFor(keys, U, ['postings:write'], R)), 'idempotency-key': randomUUID() },
          // 30 days ahead: inside the 3-month scheduling horizon (T1503) on any run date.
          body: {
            restaurantId: R,
            positionCode: 'SERVER',
            startAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
            endAt: new Date(Date.now() + 30 * 86_400_000 + 5 * 3_600_000).toISOString(),
            hourlyRateCents: 1500,
          },
        }),
        noParams(),
      );
      await expectProblem(res, 503, 'UNAVAILABLE');
      expect((await t.query('SELECT count(*)::int AS n FROM posting')).rows[0]).toEqual({ n: 1 });
    });

    it('POST below the floor → 422 RATE_BELOW_MINIMUM (E30)', async () => {
      const res = await postings.POST(
        apiRequest('POST', '/postings', {
          headers: { ...(await authFor(keys, U, ['postings:write'], R)), 'idempotency-key': randomUUID() },
          body: { restaurantId: R, positionCode: 'SERVER', startAt: '2030-03-05T22:00:00.000Z', endAt: '2030-03-06T03:00:00.000Z', hourlyRateCents: 900 },
        }),
        noParams(),
      );
      await expectProblem(res, 422, 'RATE_BELOW_MINIMUM');
    });

    it('T1505 POST /postings/from-shift: 401 without a token, 403 without postings:write, 403 FORBIDDEN_TENANT for another restaurant, 503 without Workforce', async () => {
      const shiftId = randomUUID();
      const req = async (headers: Record<string, string>, restaurantId = R) =>
        fromShift.POST(apiRequest('POST', '/postings/from-shift', { headers, body: { restaurantId, shiftId, hourlyRateCents: 1500 } }), noParams());
      expect((await req({})).status).toBe(401);
      expect((await req(await authFor(keys, U, ['postings:read'], R))).status).toBe(403);
      await expectProblem(await req(await authFor(keys, U, ['postings:write'], R2)), 403, 'FORBIDDEN_TENANT');
      await expectProblem(await req(await authFor(keys, U, ['postings:write'], R2), R2), 422, 'UNPROCESSABLE'); // not in the read model
      await expectProblem(await req(await authFor(keys, U, ['postings:write'], R)), 503, 'UNAVAILABLE');
      expect((await t.query('SELECT count(*)::int AS n FROM posting')).rows[0]).toEqual({ n: 1 });
    });

    it('PATCH by another tenant is 404', async () => {
      await expectProblem(
        await posting.PATCH(apiRequest('PATCH', `/postings/${gigId}`, { headers: await authFor(keys, U, ['postings:write'], R2), body: { version: 1, note: 'x' } }), withId(gigId)),
        404,
        'NOT_FOUND',
      );
    });
  });

  it('expire cron: 401 without the secret; with it, past OPEN postings expire', async () => {
    expect((await expire.POST(new Request('http://marketplace.test/api/internal/postings/expire', { method: 'POST' }))).status).toBe(401);
    await t.query(`UPDATE posting SET start_at = now() - interval '1 hour', end_at = now() + interval '1 hour'`);
    const res = await expire.POST(
      new Request('http://marketplace.test/api/internal/postings/expire', { method: 'POST', headers: { authorization: 'Bearer cron-test-secret' } }),
    );
    expect(await res.json()).toEqual({ expired: 1 });
  });
});
