// Blocks on real Postgres: both sides, idempotent creates, one row per pair (the other side's block is never revealed), only the
// creating side can remove or list its block, and blocking expires the pending offers between the pair.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError } from '../../server/errors';
import type { OfferActor } from '../offers/offers';
import { seedOffer, seedPosting, NOW, OWNER, R, R2, STRANGER, W1, W2, resetMarketplace } from '../ratings/test-seed';
import { blockRestaurant, blockWorker, listBlocks, removeBlock, type BlockDeps } from './blocks';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const worker = (userId: string): OfferActor => ({ userId, tenantId: undefined, scopes: ['profile:write'] });
const owner: OfferActor = { userId: OWNER, tenantId: R, scopes: ['profile:write', 'postings:write'] };

async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(MarketplaceError);
  expect((err as MarketplaceError).code).toBe(code);
}

run('blocks (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let deps: BlockDeps;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetMarketplace(t);
    deps = { prisma: t.prisma, now: () => NOW };
  });

  it('the worker blocks a restaurant (201); the same block again is idempotent (200, same DTO)', async () => {
    const first = await blockRestaurant(deps, worker(W1), { restaurantId: R });
    expect(first).toEqual({
      status: 201,
      body: { userId: W1, restaurantId: R, blockedBy: 'WORKER', createdAt: NOW.toISOString() },
    });
    const again = await blockRestaurant(deps, worker(W1), { restaurantId: R });
    expect(again).toEqual({ status: 200, body: first.body });
    expect((await t.query(`SELECT count(*)::int AS n FROM block`)).rows[0]).toEqual({ n: 1 });
  });

  it('the restaurant blocks a worker (201) for its own tenant only; without postings:write it is 403 FORBIDDEN_TENANT', async () => {
    const res = await blockWorker(deps, owner, { workerUserId: W2 });
    expect(res).toMatchObject({ status: 201, body: { userId: W2, restaurantId: R, blockedBy: 'RESTAURANT' } });
    await expectCode(blockWorker(deps, { userId: OWNER, tenantId: R, scopes: ['profile:write'] }, { workerUserId: W2 }), 'FORBIDDEN_TENANT');
    await expectCode(blockWorker(deps, worker(OWNER), { workerUserId: W2 }), 'FORBIDDEN_TENANT');
  });

  it('a pair already blocked by the other side answers like an own block (nothing revealed) and is not overwritten', async () => {
    await blockRestaurant(deps, worker(W1), { restaurantId: R });
    const res = await blockWorker(deps, owner, { workerUserId: W1 });
    expect(res).toMatchObject({ status: 200, body: { userId: W1, restaurantId: R, blockedBy: 'RESTAURANT' } });
    expect((await t.query(`SELECT blocked_by FROM block`)).rows).toEqual([{ blocked_by: 'WORKER' }]);
  });

  it('only the creating side can list or remove its block: the other side sees nothing and removes nothing', async () => {
    await blockRestaurant(deps, worker(W1), { restaurantId: R });
    expect(await listBlocks(t.prisma, worker(W1), { side: 'worker' })).toHaveLength(1);
    expect(await listBlocks(t.prisma, owner, { side: 'restaurant' })).toEqual([]);
    expect(await removeBlock(t.prisma, owner, { workerUserId: W1 })).toEqual({ removed: false });

    await blockWorker(deps, owner, { workerUserId: W2 });
    expect(await listBlocks(t.prisma, worker(W2), { side: 'worker' })).toEqual([]);
    expect(await listBlocks(t.prisma, owner, { side: 'restaurant' })).toHaveLength(1);
    expect(await removeBlock(t.prisma, worker(W2), { restaurantId: R })).toEqual({ removed: false });
    expect(await t.query(`SELECT count(*)::int AS n FROM block`)).toMatchObject({ rows: [{ n: 2 }] });
  });

  it('the creating side removes its block: { removed: true }, then { removed: false } when there is nothing left', async () => {
    await blockRestaurant(deps, worker(W1), { restaurantId: R });
    expect(await removeBlock(t.prisma, worker(W1), { restaurantId: R })).toEqual({ removed: true });
    expect(await removeBlock(t.prisma, worker(W1), { restaurantId: R })).toEqual({ removed: false });

    await blockWorker(deps, owner, { workerUserId: W2 });
    expect(await removeBlock(t.prisma, owner, { workerUserId: W2 })).toEqual({ removed: true });
  });

  it('the restaurant list is its own blocks only, not another restaurant or a worker-made block', async () => {
    await blockWorker(deps, owner, { workerUserId: W2 });
    await blockRestaurant(deps, worker(W1), { restaurantId: R2 });
    const mine = await listBlocks(t.prisma, owner, { side: 'restaurant' });
    expect(mine.map((b) => [b.userId, b.blockedBy])).toEqual([[W2, 'RESTAURANT']]);
    await expectCode(listBlocks(t.prisma, { userId: OWNER, tenantId: R, scopes: ['profile:write'] }, { side: 'restaurant' }), 'FORBIDDEN_TENANT');
  });

  it('the query is checked: an unknown side is 400, and a removal needs exactly one of restaurantId or workerUserId', async () => {
    await expectCode(listBlocks(t.prisma, worker(W1), { side: 'both' }), 'VALIDATION');
    await expectCode(removeBlock(t.prisma, worker(W1), {}), 'VALIDATION');
    await expectCode(removeBlock(t.prisma, owner, { restaurantId: R, workerUserId: W1 }), 'VALIDATION');
  });

  it('blocking expires the pending offers and applications between the pair (one offer.expired each), in the same transaction', async () => {
    const p1 = await seedPosting(t);
    const p2 = await seedPosting(t);
    const p3 = await seedPosting(t);
    const offered = await seedOffer(t, { postingId: p1, workerUserId: W1, status: 'OFFERED' });
    const applied = await seedOffer(t, { postingId: p2, workerUserId: W1, status: 'APPLIED', kind: 'APPLICATION' });
    const accepted = await seedOffer(t, { postingId: p3, workerUserId: W1, status: 'ACCEPTED_BY_WORKER' });
    const otherWorker = await seedOffer(t, { postingId: p1, workerUserId: W2, status: 'OFFERED' });

    await blockRestaurant(deps, worker(W1), { restaurantId: R });

    const statuses = (await t.query(`SELECT id, status, version FROM offer ORDER BY id`)).rows as { id: string; status: string; version: number }[];
    const byId = new Map(statuses.map((r) => [r.id, r]));
    expect(byId.get(offered)).toMatchObject({ status: 'EXPIRED', version: 2 });
    expect(byId.get(applied)).toMatchObject({ status: 'EXPIRED', version: 2 });
    expect(byId.get(accepted)).toMatchObject({ status: 'ACCEPTED_BY_WORKER', version: 1 });
    expect(byId.get(otherWorker)).toMatchObject({ status: 'OFFERED', version: 1 });

    const events = (await t.query(`SELECT aggregate_id, aggregate_version, tenant_id, payload FROM outbox_event WHERE type = 'marketplace.offer.expired' ORDER BY aggregate_id`)).rows;
    expect(events).toHaveLength(2);
    expect(events.map((e: { aggregate_id: string }) => e.aggregate_id).sort()).toEqual([offered, applied].sort());
    expect(events[0]).toMatchObject({ aggregate_version: 2, tenant_id: R });
    expect(events[0].payload).toMatchObject({ restaurantId: R, workerUserId: W1, hourlyRateCents: 1500 });
  });

  it('the restaurant blocking a worker also expires that pair\'s pending offers', async () => {
    const p = await seedPosting(t);
    const offered = await seedOffer(t, { postingId: p, workerUserId: W1, status: 'OFFERED' });
    await blockWorker(deps, owner, { workerUserId: W1 });
    expect((await t.query(`SELECT status FROM offer WHERE id = $1`, [offered])).rows).toEqual([{ status: 'EXPIRED' }]);
  });

  it('a block with no pending offers writes no events', async () => {
    await blockRestaurant(deps, worker(STRANGER), { restaurantId: R });
    expect((await t.query(`SELECT count(*)::int AS n FROM outbox_event`)).rows).toEqual([{ n: 0 }]);
  });
});
