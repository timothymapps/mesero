// T609 routes: scopes, the restaurant side needs postings:write for its tenant, worker applies with a user-level
// token, crons fail closed. Domain behaviour is covered in domain/offers/offers.test.ts.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, withId } from '../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../lib/env', () => ({
  env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys, OFFER_TTL_HOURS: 24, MIN_HOURLY_RATE_CENTS: 0, CRON_SECRET: 'cron-test-secret' }),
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

  it('crons fail closed without CRON_SECRET', async () => {
    for (const h of [expire.POST, retry.POST, drain.POST]) {
      expect((await h(new Request('http://marketplace.test/x', { method: 'POST' }))).status).toBe(401);
    }
    const ok = await expire.POST(new Request('http://marketplace.test/x', { method: 'POST', headers: { authorization: 'Bearer cron-test-secret' } }));
    expect(await ok.json()).toEqual({ offers: 0, postings: 0 });
  });
});
