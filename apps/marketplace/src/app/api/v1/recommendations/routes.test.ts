// T606 routes: scopes and auth on the two worker/owner GETs, the cron fails closed. Domain behaviour is covered in
// domain/recommend/recommend.test.ts.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys } from '../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({
  publicKeys: {} as Record<string, string>,
  prisma: undefined as unknown,
  occupancy: undefined as unknown,
}));
vi.mock('../../../../lib/env', () => ({
  env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys, CRON_SECRET: 'cron-test-secret' }),
}));
vi.mock('../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/db')>()),
  db: () => state.prisma,
}));
vi.mock('../../../../lib/deps', () => ({
  occupancyChecker: () => state.occupancy,
}));

const gaps = await import('./gaps/[postingId]/route');
const forMe = await import('./for-me/route');
const refresh = await import('../../internal/recommendations/refresh/route');
const { FakeOccupancy } = await import('../../../../lib/calendar-http');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;
const R = '00000000-0000-4000-8000-0000000000a1';
const OWNER = '00000000-0000-4000-8000-0000000000d1';
const W = '00000000-0000-4000-8000-0000000000e1';
const START = '2027-03-05T22:00:00.000Z';
const END = '2027-03-06T03:00:00.000Z';
const WIN = [{ startAt: '2027-03-05T18:00:00.000Z', endAt: '2027-03-06T06:00:00.000Z' }];
const BASE = 'http://marketplace.test/api/v1';

run('recommendation routes (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;
  let postingId: string;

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
    state.occupancy = new FakeOccupancy();
    await t.query(
      'DELETE FROM recommendation; DELETE FROM match; DELETE FROM offer; DELETE FROM posting; DELETE FROM restaurant_public; DELETE FROM worker_profile; DELETE FROM worker_availability; DELETE FROM block',
    );
    await t.prisma.restaurantPublic.create({
      data: { restaurantId: R, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', tipPolicy: 'POOLED', isListed: true, version: 1 },
    });
    await t.prisma.workerProfile.create({
      data: {
        userId: W,
        firstName: 'Ana',
        lastInitial: 'R',
        positions: ['SERVER'],
        townCodes: ['SAN_JUAN'],
        preferredDays: [],
        preferredBands: [],
        discoverable: true,
      },
    });
    await t.prisma.workerAvailability.create({ data: { userId: W, restaurantId: R, windows: WIN, version: 1 } });
    postingId = randomUUID();
    await t.prisma.posting.create({
      data: { id: postingId, restaurantId: R, shiftId: randomUUID(), positionCode: 'SERVER', startAt: new Date(START), endAt: new Date(END), hourlyRateCents: 1800, tipPolicy: 'POOLED' },
    });
  });

  const gapCtx = (id: string) => ({ params: Promise.resolve({ postingId: id }) });

  it('GET gaps: no token → 401; a token without search:read → 403', async () => {
    const res = await gaps.GET(apiRequest('GET', `/recommendations/gaps/${postingId}`), gapCtx(postingId));
    expect(res.status).toBe(401);
    const noScope = await gaps.GET(
      apiRequest('GET', `/recommendations/gaps/${postingId}`, { headers: await authFor(keys, OWNER, ['postings:write'], R) }),
      gapCtx(postingId),
    );
    expect(noScope.status).toBe(403);
  });

  it('GET gaps: search:read without postings:write → NOT_FOUND; owner with both → 200 ranked workers', async () => {
    const staff = await gaps.GET(
      apiRequest('GET', `/recommendations/gaps/${postingId}`, { headers: await authFor(keys, OWNER, ['search:read'], R) }),
      gapCtx(postingId),
    );
    await expectProblem(staff, 404, 'NOT_FOUND');

    const ok = await gaps.GET(
      apiRequest('GET', `/recommendations/gaps/${postingId}`, { headers: await authFor(keys, OWNER, ['search:read', 'postings:write'], R) }),
      gapCtx(postingId),
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { userId: string; score: number; reasons: string[] }[];
    expect(body.map((c) => c.userId)).toEqual([W]);
    expect(body[0]!.reasons).toContain('matching.reason.available');
  });

  it('GET for-me: no token → 401; without profile:read → 403; with it → 200 ranked postings', async () => {
    expect((await forMe.GET(apiRequest('GET', '/recommendations/for-me'), { params: Promise.resolve({}) })).status).toBe(401);
    const noScope = await forMe.GET(
      apiRequest('GET', '/recommendations/for-me', { headers: await authFor(keys, W, ['search:read']) }),
      { params: Promise.resolve({}) },
    );
    expect(noScope.status).toBe(403);

    const ok = await forMe.GET(
      apiRequest('GET', '/recommendations/for-me', { headers: await authFor(keys, W, ['profile:read']) }),
      { params: Promise.resolve({}) },
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { id: string; reasons: string[]; mismatches: string[] }[];
    expect(body.map((p) => p.id)).toEqual([postingId]);
    expect(body[0]!.reasons).toContain('matching.reason.available');
    expect(body[0]!.mismatches).toEqual([]);
  });

  it('cron refresh fails closed without the cron secret and fills the cache with it', async () => {
    const url = `${BASE.replace('/api/v1', '')}/api/internal/recommendations/refresh`;
    expect((await refresh.GET(new Request(url))).status).toBe(401);
    expect((await refresh.POST(new Request(url, { method: 'POST', headers: { authorization: 'Bearer wrong' } }))).status).toBe(401);

    const ok = await refresh.POST(new Request(url, { method: 'POST', headers: { authorization: 'Bearer cron-test-secret' } }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await ok.json()).toEqual({ postings: 1, rows: 1, skipped: 0 });
  });
});
