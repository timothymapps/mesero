// Blocks (T611). A block stops a worker and a restaurant from finding each other: no offers or applications in either
// direction. Blocking also expires the pending offers between the pair, in the same transaction. A (worker, restaurant)
// pair has at most one block row, so it records the side that made it. Only that side can list or remove it.
import { BlockBody, Id, RestaurantBlockBody, type BlockDto as BlockDtoT } from '@mesero/contracts';
import { enqueue, prismaTx } from '@mesero/events';
import type { Block, PrismaClient } from '../../generated/prisma/client';
import { marketplaceTx, type MarketplaceTx } from '../../lib/tx';
import { isUniqueViolation, MarketplaceError, parseInput } from '../../server/errors';
import type { OfferActor } from '../offers/offers';

export interface BlockDeps {
  prisma: PrismaClient;
  now: () => Date;
}

type BlockedBy = 'WORKER' | 'RESTAURANT';
const PENDING = ['OFFERED', 'APPLIED'] as const;

export function toBlockDto(b: Block): BlockDtoT {
  return {
    userId: b.userId,
    restaurantId: b.restaurantId,
    blockedBy: b.blockedBy as BlockedBy,
    createdAt: b.createdAt.toISOString(),
  };
}

/** Restaurant-side actions need the token's tenant and `postings:write`. */
function restaurantOf(actor: OfferActor): string {
  if (!actor.tenantId || !actor.scopes.includes('postings:write')) throw new MarketplaceError('FORBIDDEN_TENANT');
  return actor.tenantId;
}

/** Expires the pending offers and applications between the pair (one offer.expired event each). */
async function expirePendingOffers(tx: MarketplaceTx, workerUserId: string, restaurantId: string): Promise<void> {
  const pending = await tx.offer.findMany({ where: { workerUserId, restaurantId, status: { in: [...PENDING] } } });
  for (const o of pending) {
    const r = await tx.offer.updateMany({
      where: { id: o.id, version: o.version, status: o.status },
      data: { status: 'EXPIRED', version: { increment: 1 } },
    });
    if (r.count !== 1) continue;
    await enqueue(prismaTx(tx), {
      type: 'marketplace.offer.expired',
      aggregateId: o.id,
      aggregateVersion: o.version + 1,
      tenantId: restaurantId,
      data: { offerId: o.id, postingId: o.postingId, restaurantId, workerUserId, hourlyRateCents: o.hourlyRateCents },
    });
  }
}

/** Idempotent: the same side blocking again gets the existing block (200). The other side already blocks: 409. */
async function upsertBlock(
  deps: BlockDeps,
  args: { userId: string; restaurantId: string; blockedBy: BlockedBy },
): Promise<{ status: 200 | 201; body: BlockDtoT }> {
  const { userId, restaurantId, blockedBy } = args;
  const key = { userId_restaurantId: { userId, restaurantId } };
  // Already blocked by the other side: the pair is blocked either way. Answer as if it were the caller's own block,
  // so neither side can learn that the other blocked them.
  const asOwn = (b: Block) => ({ status: 200 as const, body: { ...toBlockDto(b), blockedBy } });
  try {
    return await marketplaceTx(deps.prisma, async (tx) => {
      const existing = await tx.block.findUnique({ where: key });
      if (existing) {
        return asOwn(existing);
      }
      const b = await tx.block.create({ data: { userId, restaurantId, blockedBy, createdAt: deps.now() } });
      await expirePendingOffers(tx, userId, restaurantId);
      return { status: 201 as const, body: toBlockDto(b) };
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // A concurrent insert for the same pair: answer from what is there now.
    const existing = await deps.prisma.block.findUnique({ where: key });
    if (existing) return asOwn(existing);
    throw e;
  }
}

/** POST /blocks (worker): the acting worker blocks a restaurant. */
export async function blockRestaurant(deps: BlockDeps, actor: OfferActor, input: unknown): Promise<{ status: 200 | 201; body: BlockDtoT }> {
  const body = parseInput(BlockBody, input);
  return upsertBlock(deps, { userId: actor.userId, restaurantId: body.restaurantId, blockedBy: 'WORKER' });
}

/** POST /blocks/restaurant (restaurant): the token's restaurant blocks a worker. */
export async function blockWorker(deps: BlockDeps, actor: OfferActor, input: unknown): Promise<{ status: 200 | 201; body: BlockDtoT }> {
  const restaurantId = restaurantOf(actor);
  const body = parseInput(RestaurantBlockBody, input);
  return upsertBlock(deps, { userId: body.workerUserId, restaurantId, blockedBy: 'RESTAURANT' });
}

export type BlockSide = 'worker' | 'restaurant';

function sideFromQuery(query: unknown): BlockSide {
  const side = (query as { side?: unknown } | null | undefined)?.side;
  if (side !== 'worker' && side !== 'restaurant') {
    throw new MarketplaceError('VALIDATION', 'side must be worker or restaurant', { side: 'side must be worker or restaurant' });
  }
  return side;
}

/** GET /blocks?side=. The worker sees their own blocks of restaurants; the restaurant sees the blocks it made. */
export async function listBlocks(prisma: PrismaClient, actor: OfferActor, query: unknown): Promise<BlockDtoT[]> {
  const side = sideFromQuery(query);
  const rows =
    side === 'worker'
      ? await prisma.block.findMany({ where: { userId: actor.userId, blockedBy: 'WORKER' }, orderBy: [{ createdAt: 'desc' }] })
      : await prisma.block.findMany({
          where: { restaurantId: restaurantOf(actor), blockedBy: 'RESTAURANT' },
          orderBy: [{ createdAt: 'desc' }],
        });
  return rows.map(toBlockDto);
}

/**
 * DELETE /blocks?restaurantId= (worker) or ?workerUserId= (restaurant). Removes the acting side's own block.
 * A block made by the other side is not visible here: 404. No block at all: `removed: false`.
 */
export async function removeBlock(prisma: PrismaClient, actor: OfferActor, query: unknown): Promise<{ removed: boolean }> {
  const q = (query ?? {}) as { restaurantId?: unknown; workerUserId?: unknown };
  const hasRestaurant = q.restaurantId !== undefined;
  const hasWorker = q.workerUserId !== undefined;
  if (hasRestaurant === hasWorker) {
    throw new MarketplaceError('VALIDATION', 'give exactly one of restaurantId or workerUserId', {
      restaurantId: 'give exactly one of restaurantId or workerUserId',
    });
  }
  const workerSide = hasRestaurant;
  const userId = workerSide ? actor.userId : parseInput(Id, q.workerUserId);
  const restaurantId = workerSide ? parseInput(Id, q.restaurantId) : restaurantOf(actor);
  const blockedBy: BlockedBy = workerSide ? 'WORKER' : 'RESTAURANT';

  // Only the side that created a block can lift it. A block by the other side answers like "nothing to remove",
  // so it is never revealed.
  const own = await prisma.block.deleteMany({ where: { userId, restaurantId, blockedBy } });
  return { removed: own.count === 1 };
}
