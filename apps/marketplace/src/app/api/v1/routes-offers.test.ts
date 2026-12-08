// T609 routes: scopes, the restaurant side needs postings:write for its tenant, worker applies with a user-level
// token, crons fail closed. Domain behaviour is covered in domain/offers/offers.test.ts.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, withId } from '../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../lib/env', () => ({
  env: () => ({
    SERVICE_PUBLIC_KEYS: state.publicKeys,
    OFFER_TTL_HOURS: 24,
    MIN_HOURLY_RATE_CENTS: 0,
    CRON_SECRET: 'cron-test-secret',
    NODE_ENV: 'test',
    IMAGE_URL_HOSTS: ['lh3.googleusercontent.com'],
  }),
}));
vi.mock('../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/db')>()),
  db: () => state.prisma,
}));

const offers = await import('./offers/route');
const respondRoute = await import('./offers/[id]/respond/route');
const applications = await import('./applications/route');
const matches = await import('./matches/route');
const expire = await import('../internal/offers/expire/route');
const retry = await import('../internal/matches/retry/route');
const drain = await import('../internal/outbox/drain/route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;
const R = '00000000-0000-4000-8000-0000000000a1';
const OWNER = '00000000-0000-4000-8000-0000000000d1';
const W = '00000000-0000-4000-8000-0000000000e1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const OWNER2 = '00000000-0000-4000-8000-0000000000d2';
const PHOTO = 'https://lh3.googleusercontent.com/a/ana-photo=s96-c';
const OFFER_KEYS = ['expiresAt', 'filledElsewhere', 'hourlyRateCents', 'id', 'job', 'kind', 'match', 'message', 'postingId', 'restaurantId', 'status', 'tipPolicy', 'worker', 'workerUserId'];
const MATCH_KEYS = ['endAt', 'failureReason', 'hourlyRateCents', 'id', 'offerId', 'positionCode', 'postingId', 'restaurantId', 'shiftId', 'startAt', 'status', 'worker', 'workerUserId'];
const WORKER_KEYS = ['bio', 'cuisineTypes', 'firstName', 'galleryUrls', 'lastInitial', 'photoUrl', 'positions', 'ratingAvg', 'ratingCount', 'userId'];

run('offer and match routes (real Postgres)', () => {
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
    await t.query('DELETE FROM match; DELETE FROM offer; DELETE FROM posting; DELETE FROM restaurant_public; DELETE FROM worker_profile');
    await t.query(
      `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, is_listed, version, updated_at)
       VALUES ($1, 'La Placita', 'la-placita', 'SAN_JUAN', 'POOLED', true, 1, now())`,
      [R],
    );
    await t.query(
      `INSERT INTO worker_profile (user_id, first_name, last_initial, positions, town_codes, preferred_days, preferred_bands, discoverable, updated_at)
       VALUES ($1, 'Ana', 'R', '{SERVER}', '{SAN_JUAN}', '{}', '{}', true, now())`,
      [W],
    );
    postingId = randomUUID();
    await t.query(
      `INSERT INTO posting (id, restaurant_id, shift_id, position_code, start_at, end_at, hourly_rate_cents, tip_policy)
       VALUES ($1, $2, $3, 'SERVER', now() + interval '3 days', now() + interval '3 days 5 hours', 1500, 'POOLED')`,
      [postingId, R, randomUUID()],
    );
  });

  it('owner offers (201); a STAFF token (no postings:write) cannot; no token → 401', async () => {
    const body = { postingId, workerUserId: W };
    expect((await offers.POST(apiRequest('POST', '/offers', { body }), noParams())).status).toBe(401);
    await expectProblem(await offers.POST(apiRequest('POST', '/offers', { headers: await authFor(keys, OWNER, ['offers:write'], R), body }), noParams()), 404, 'NOT_FOUND');
    const ok = await offers.POST(apiRequest('POST', '/offers', { headers: await authFor(keys, OWNER, ['offers:write', 'postings:write'], R), body }), noParams());
    expect(ok.status).toBe(201);
    const offer = (await ok.json()) as { id: string; status: string };
    expect(offer.status).toBe('OFFERED');
    // Worker declines through the respond route with a user-level token.
    const res = await respondRoute.POST(apiRequest('POST', `/offers/${offer.id}/respond`, { headers: await authFor(keys, W, ['offers:write']), body: { action: 'DECLINE' } }), withId(offer.id));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ offer: { status: 'DECLINED' }, match: null });
  });

  it('worker applies with a user-level token; lists by side; matches needs matches:read', async () => {
    const res = await applications.POST(apiRequest('POST', '/applications', { headers: await authFor(keys, W, ['offers:write']), body: { postingId } }), noParams());
    expect(res.status).toBe(201);
    const mine = await offers.GET(apiRequest('GET', '/offers?role=worker', { headers: await authFor(keys, W, ['offers:read']) }), noParams());
    expect(((await mine.json()) as unknown[]).length).toBe(1);
    await expectProblem(await offers.GET(apiRequest('GET', '/offers?role=restaurant', { headers: await authFor(keys, W, ['offers:read']) }), noParams()), 403, 'FORBIDDEN_TENANT');
    expect((await matches.GET(apiRequest('GET', '/matches?role=worker', { headers: await authFor(keys, W, ['offers:read']) }), noParams())).status).toBe(403);
    const m = await matches.GET(apiRequest('GET', '/matches?role=worker', { headers: await authFor(keys, W, ['matches:read']) }), noParams());
    expect(await m.json()).toEqual([]);
  });

  it("who's who (T1100): the restaurant sees the worker card on its own offers and matches only; the worker sees null", async () => {
    // Not discoverable, with a photo and a rating: applying still shares the card with that restaurant.
    await t.query(`UPDATE worker_profile SET discoverable = false, photo_url = $2, rating_avg = 4.8, rating_count = 12 WHERE user_id = $1`, [W, PHOTO]);
    await t.query(
      `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, is_listed, version, updated_at)
       VALUES ($1, 'El Otro', 'el-otro', 'PONCE', 'NONE', true, 1, now())`,
      [R2],
    );
    const ownerOf = (r: string, u: string) => authFor(keys, u, ['offers:read', 'offers:write', 'matches:read', 'postings:read', 'postings:write'], r);
    const workerAuth = () => authFor(keys, W, ['offers:read', 'offers:write', 'matches:read']);
    const json = async (res: Response) => {
      expect(res.status).toBeLessThan(300);
      return (await res.json()) as Record<string, unknown>[];
    };

    const applied = await applications.POST(apiRequest('POST', '/applications', { headers: await workerAuth(), body: { postingId } }), noParams());
    expect(applied.status).toBe(201);
    const application = (await applied.json()) as { id: string; worker: unknown };
    expect(application.worker).toBeNull(); // the worker's own view

    const list = await json(await offers.GET(apiRequest('GET', '/offers?role=restaurant', { headers: await ownerOf(R, OWNER) }), noParams()));
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]!).sort()).toEqual(OFFER_KEYS);
    expect(list[0]!.worker).toEqual({ userId: W, firstName: 'Ana', lastInitial: 'R', bio: null, photoUrl: PHOTO, galleryUrls: [], positions: ['SERVER'], cuisineTypes: [], ratingAvg: 4.8, ratingCount: 12 });
    expect(Object.keys(list[0]!.worker as object).sort()).toEqual(WORKER_KEYS);
    expect(JSON.stringify(list)).not.toMatch(/phone|email|@/i);

    // Another restaurant neither lists it nor can act on it.
    expect(await json(await offers.GET(apiRequest('GET', '/offers?role=restaurant', { headers: await ownerOf(R2, OWNER2) }), noParams()))).toEqual([]);
    await expectProblem(
      await respondRoute.POST(apiRequest('POST', `/offers/${application.id}/respond`, { headers: await ownerOf(R2, OWNER2), body: { action: 'ACCEPT' } }), withId(application.id)),
      404,
      'NOT_FOUND',
    );
    // The worker's own list carries no card.
    const mine = await json(await offers.GET(apiRequest('GET', '/offers?role=worker', { headers: await workerAuth() }), noParams()));
    expect(mine.map((o) => o.worker)).toEqual([null]);

    // The owner accepts (Workforce is not configured here, so the match stays RESERVING): both carry the card.
    const accepted = await respondRoute.POST(
      apiRequest('POST', `/offers/${application.id}/respond`, { headers: await ownerOf(R, OWNER), body: { action: 'ACCEPT' } }),
      withId(application.id),
    );
    expect(accepted.status).toBe(200);
    const result = (await accepted.json()) as { offer: Record<string, unknown>; match: Record<string, unknown> };
    expect((result.offer.worker as { userId: string }).userId).toBe(W);
    expect(Object.keys(result.match).sort()).toEqual(MATCH_KEYS);
    expect((result.match.worker as { photoUrl: string }).photoUrl).toBe(PHOTO);

    const ms = await json(await matches.GET(apiRequest('GET', '/matches?role=restaurant', { headers: await ownerOf(R, OWNER) }), noParams()));
    expect(ms).toHaveLength(1);
    expect(Object.keys(ms[0]!.worker as object).sort()).toEqual(WORKER_KEYS);
    expect(JSON.stringify(ms)).not.toMatch(/phone|email|@/i);
    expect(await json(await matches.GET(apiRequest('GET', '/matches?role=restaurant', { headers: await ownerOf(R2, OWNER2) }), noParams()))).toEqual([]);
    const myMatches = await json(await matches.GET(apiRequest('GET', '/matches?role=worker', { headers: await workerAuth() }), noParams()));
    expect(myMatches.map((m) => m.worker)).toEqual([null]);
  });

  it('crons fail closed without CRON_SECRET', async () => {
    for (const h of [expire.POST, retry.POST, drain.POST]) {
      expect((await h(new Request('http://marketplace.test/x', { method: 'POST' }))).status).toBe(401);
    }
    const ok = await expire.POST(new Request('http://marketplace.test/x', { method: 'POST', headers: { authorization: 'Bearer cron-test-secret' } }));
    expect(await ok.json()).toEqual({ offers: 0, postings: 0 });
  });
});
