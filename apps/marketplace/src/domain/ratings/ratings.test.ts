// Ratings on real Postgres: one rating per side, 24-hour edit window, nothing before COMPLETED, strangers get 404,
// the aggregates on WorkerProfile and RestaurantPublic, the event, and the parties-only read.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError } from '../../server/errors';
import type { OfferActor } from '../offers/offers';
import { listRatingsForMatch, rateMatch, type RatingDeps } from './ratings';
import { NOW, OWNER, R, R2, STRANGER, W1, W2, resetMarketplace, seedMatch } from './test-seed';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;
const HOUR = 3_600_000;

const worker = (userId: string): OfferActor => ({ userId, tenantId: undefined, scopes: ['ratings:write'] });
const owner: OfferActor = { userId: OWNER, tenantId: R, scopes: ['ratings:write', 'postings:write'] };

async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(MarketplaceError);
  expect((err as MarketplaceError).code).toBe(code);
}

run('ratings (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let now: Date;
  let deps: RatingDeps;

  const count = async (sql: string, params: unknown[] = []) => (await t.query(sql, params)).rows[0] as { n?: number };

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetMarketplace(t);
    now = NOW;
    deps = { prisma: t.prisma, now: () => now };
  });

  it('one rating per side: the worker and the restaurant each create theirs (201), and each side has exactly one row', async () => {
    const { matchId } = await seedMatch(t);
    const w = await rateMatch(deps, worker(W1), { matchId, stars: 4, comment: '  Puntual  ' });
    expect(w).toMatchObject({ status: 201, body: { matchId, raterRole: 'WORKER', stars: 4, comment: 'Puntual' } });
    const r = await rateMatch(deps, owner, { matchId, stars: 5 });
    expect(r).toMatchObject({ status: 201, body: { matchId, raterRole: 'RESTAURANT', stars: 5, comment: null } });
    const rows = await t.query(`SELECT rater_role, count(*)::int AS n FROM rating GROUP BY rater_role ORDER BY rater_role`);
    expect(rows.rows).toEqual([
      { rater_role: 'RESTAURANT', n: 1 },
      { rater_role: 'WORKER', n: 1 },
    ]);
  });

  it('a second rating from the same side within 24 hours edits it (200, same id, new stars and comment)', async () => {
    const { matchId } = await seedMatch(t);
    const first = await rateMatch(deps, worker(W1), { matchId, stars: 2, comment: 'Tarde' });
    now = new Date(NOW.getTime() + 23 * HOUR);
    const second = await rateMatch(deps, worker(W1), { matchId, stars: 5 });
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body).toMatchObject({ stars: 5, comment: null });
    expect((await count(`SELECT count(*)::int AS n FROM rating`)).n).toBe(1);
  });

  it('after 24 hours the rating is final: 409', async () => {
    const { matchId } = await seedMatch(t);
    await rateMatch(deps, worker(W1), { matchId, stars: 2 });
    now = new Date(NOW.getTime() + 24 * HOUR);
    await expectCode(rateMatch(deps, worker(W1), { matchId, stars: 5 }), 'CONFLICT');
    expect((await t.query(`SELECT stars FROM rating`)).rows).toEqual([{ stars: 2 }]);
  });

  it('nothing can be rated before the shift is COMPLETED (CONFIRMED → 409, no row)', async () => {
    const { matchId } = await seedMatch(t, { status: 'CONFIRMED' });
    await expectCode(rateMatch(deps, worker(W1), { matchId, stars: 3 }), 'CONFLICT');
    await expectCode(rateMatch(deps, owner, { matchId, stars: 3 }), 'CONFLICT');
    expect((await count(`SELECT count(*)::int AS n FROM rating`)).n).toBe(0);
  });

  it('a PAID match can still be rated', async () => {
    const { matchId } = await seedMatch(t, { status: 'PAID' });
    expect((await rateMatch(deps, owner, { matchId, stars: 4 })).status).toBe(201);
  });

  it('a stranger, another restaurant, or a restaurant token without postings:write gets 404', async () => {
    const { matchId } = await seedMatch(t);
    await expectCode(rateMatch(deps, worker(STRANGER), { matchId, stars: 3 }), 'NOT_FOUND');
    await expectCode(rateMatch(deps, { userId: OWNER, tenantId: R2, scopes: ['ratings:write', 'postings:write'] }, { matchId, stars: 3 }), 'NOT_FOUND');
    await expectCode(rateMatch(deps, { userId: OWNER, tenantId: R, scopes: ['ratings:write'] }, { matchId, stars: 3 }), 'NOT_FOUND');
    await expectCode(rateMatch(deps, worker(W1), { matchId: '00000000-0000-4000-8000-000000000000', stars: 3 }), 'NOT_FOUND');
  });

  it('rejects an out-of-range star value before touching the match', async () => {
    const { matchId } = await seedMatch(t);
    await expectCode(rateMatch(deps, worker(W1), { matchId, stars: 6 }), 'VALIDATION');
  });

  it('aggregates: WorkerProfile gets the average of the restaurants ratings, RestaurantPublic the average of the workers', async () => {
    const m1 = await seedMatch(t, { workerUserId: W1 });
    const m2 = await seedMatch(t, { workerUserId: W1 });
    await rateMatch(deps, owner, { matchId: m1.matchId, stars: 4 });
    await rateMatch(deps, { userId: OWNER, tenantId: R, scopes: ['ratings:write', 'postings:write'] }, { matchId: m2.matchId, stars: 5 });
    await rateMatch(deps, worker(W1), { matchId: m1.matchId, stars: 3 });
    await rateMatch(deps, worker(W1), { matchId: m2.matchId, stars: 2 });

    const profile = (await t.query(`SELECT rating_avg, rating_count FROM worker_profile WHERE user_id = $1`, [W1])).rows[0];
    expect(profile).toEqual({ rating_avg: 4.5, rating_count: 2 });
    const restaurant = (await t.query(`SELECT rating_avg, rating_count FROM restaurant_public WHERE restaurant_id = $1`, [R])).rows[0];
    expect(restaurant).toEqual({ rating_avg: 2.5, rating_count: 2 });
    const untouched = (await t.query(`SELECT rating_avg, rating_count FROM worker_profile WHERE user_id = $1`, [W2])).rows[0];
    expect(untouched).toEqual({ rating_avg: null, rating_count: 0 });
  });

  it('an edit refreshes the aggregates, and a rating from another side does not count toward the wrong aggregate', async () => {
    const m = await seedMatch(t, { workerUserId: W1 });
    await rateMatch(deps, owner, { matchId: m.matchId, stars: 1 });
    await rateMatch(deps, worker(W1), { matchId: m.matchId, stars: 5 });
    now = new Date(NOW.getTime() + HOUR);
    await rateMatch(deps, owner, { matchId: m.matchId, stars: 5 });
    const profile = (await t.query(`SELECT rating_avg, rating_count FROM worker_profile WHERE user_id = $1`, [W1])).rows[0];
    expect(profile).toEqual({ rating_avg: 5, rating_count: 1 });
    const restaurant = (await t.query(`SELECT rating_avg, rating_count FROM restaurant_public WHERE restaurant_id = $1`, [R])).rows[0];
    expect(restaurant).toEqual({ rating_avg: 5, rating_count: 1 });
  });

  it('a worker without a profile row does not break the rating (the aggregate update matches nothing)', async () => {
    await t.query(`DELETE FROM worker_profile WHERE user_id = $1`, [W2]);
    const { matchId } = await seedMatch(t, { workerUserId: W2 });
    expect((await rateMatch(deps, owner, { matchId, stars: 3 })).status).toBe(201);
  });

  it('emits marketplace.rating.created with the match and stars: aggregate version 1 on create, 2 on edit', async () => {
    const { matchId } = await seedMatch(t);
    const created = await rateMatch(deps, worker(W1), { matchId, stars: 4 });
    await rateMatch(deps, worker(W1), { matchId, stars: 5 });
    const events = (
      await t.query(`SELECT aggregate_id, aggregate_version, tenant_id, payload FROM outbox_event WHERE type = 'marketplace.rating.created' ORDER BY seq`)
    ).rows;
    expect(events).toEqual([
      { aggregate_id: created.body.id, aggregate_version: 1, tenant_id: R, payload: { matchId, stars: 4 } },
      { aggregate_id: created.body.id, aggregate_version: 2, tenant_id: R, payload: { matchId, stars: 5 } },
    ]);
  });

  it('two creates by the same side at once: one row; the second is either an edit (200) or a 409, never a second row', async () => {
    const { matchId } = await seedMatch(t);
    const results = await Promise.allSettled([rateMatch(deps, worker(W1), { matchId, stars: 1 }), rateMatch(deps, worker(W1), { matchId, stars: 2 })]);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'CONFLICT' });
    }
    const statuses = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.status] : []));
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect((await count(`SELECT count(*)::int AS n FROM rating`)).n).toBe(1);
  });

  it('listing a match: only its two parties, and no user ids in the output', async () => {
    const { matchId } = await seedMatch(t);
    await rateMatch(deps, worker(W1), { matchId, stars: 4 });
    // Rated an hour later, so the list order (createdAt) does not depend on the random ids.
    await rateMatch({ ...deps, now: () => new Date(deps.now().getTime() + 3_600_000) }, owner, { matchId, stars: 5 });
    const list = await listRatingsForMatch(t.prisma, worker(W1), { matchId });
    expect(list.map((r) => r.raterRole)).toEqual(['WORKER', 'RESTAURANT']);
    expect(JSON.stringify(list)).not.toContain(W1);
    expect(JSON.stringify(list)).not.toContain(OWNER);
    expect(await listRatingsForMatch(t.prisma, owner, { matchId })).toHaveLength(2);
    await expectCode(listRatingsForMatch(t.prisma, worker(STRANGER), { matchId }), 'NOT_FOUND');
    await expectCode(listRatingsForMatch(t.prisma, worker(W1), {}), 'VALIDATION');
  });
});
