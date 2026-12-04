// Ratings (T611). After a match is COMPLETED (or PAID) each side rates once. The worker rates the restaurant and the
// restaurant rates the worker. A rating can be edited for 24 hours after it was created; after that it is final.
// Every write runs in one transaction with the aggregate refresh (WorkerProfile / RestaurantPublic) and the
// marketplace.rating.created event.
import { CreateRatingBody, Id, type RatingDto as RatingDtoT } from '@mesero/contracts';
import { enqueue, prismaTx } from '@mesero/events';
import type { Match, PrismaClient, Rating } from '../../generated/prisma/client';
import { marketplaceTx, type MarketplaceTx } from '../../lib/tx';
import { isUniqueViolation, MarketplaceError, parseInput } from '../../server/errors';
import type { OfferActor } from '../offers/offers';

export interface RatingDeps {
  prisma: PrismaClient;
  now: () => Date;
}

type Side = 'RESTAURANT' | 'WORKER';

export const EDIT_WINDOW_MS = 24 * 3_600_000;
const RATABLE = ['COMPLETED', 'PAID'] as const;

export function toRatingDto(r: Rating): RatingDtoT {
  return {
    id: r.id,
    matchId: r.matchId,
    raterRole: r.raterRole,
    stars: r.stars,
    comment: r.comment,
    createdAt: r.createdAt.toISOString(),
  };
}

const actsForRestaurant = (actor: OfferActor, restaurantId: string) =>
  actor.tenantId === restaurantId && actor.scopes.includes('postings:write');

/** The side the actor rates from, or undefined when the actor is not a party. The restaurant side wins if both apply. */
function sideOf(actor: OfferActor, match: Match): Side | undefined {
  if (actsForRestaurant(actor, match.restaurantId)) return 'RESTAURANT';
  if (actor.userId === match.workerUserId) return 'WORKER';
  return undefined;
}

/** A stranger and a missing match look the same: 404. */
async function loadParty(prisma: PrismaClient, actor: OfferActor, matchId: string): Promise<{ match: Match; side: Side }> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  const side = match ? sideOf(actor, match) : undefined;
  if (!match || !side) throw new MarketplaceError('NOT_FOUND');
  return { match, side };
}

/** Average of the stars rated by one side, rounded to 2 decimals; null when there is nothing to average. */
function aggregateOf(a: { _avg: { stars: number | null }; _count: { _all: number } }) {
  const count = a._count._all;
  const avg = a._avg.stars;
  return {
    ratingAvg: count === 0 || avg === null ? null : Math.round(avg * 100) / 100,
    ratingCount: count,
  };
}

/** Recomputes both aggregates for the match's worker and restaurant from the rating table. */
async function refreshAggregates(tx: MarketplaceTx, match: Match): Promise<void> {
  const forWorker = await tx.rating.aggregate({
    where: { raterRole: 'RESTAURANT', match: { workerUserId: match.workerUserId } },
    _avg: { stars: true },
    _count: { _all: true },
  });
  await tx.workerProfile.updateMany({ where: { userId: match.workerUserId }, data: aggregateOf(forWorker) });

  const forRestaurant = await tx.rating.aggregate({
    where: { raterRole: 'WORKER', match: { restaurantId: match.restaurantId } },
    _avg: { stars: true },
    _count: { _all: true },
  });
  await tx.restaurantPublic.updateMany({ where: { restaurantId: match.restaurantId }, data: aggregateOf(forRestaurant) });
}

/**
 * POST /ratings. Creates the caller's rating for the match (201), or edits it within 24 hours of its creation (200).
 * Before the match is COMPLETED nothing can be rated (409); after the window the rating is final (409).
 */
export async function rateMatch(deps: RatingDeps, actor: OfferActor, input: unknown): Promise<{ status: 200 | 201; body: RatingDtoT }> {
  const body = parseInput(CreateRatingBody, input);
  const { match, side } = await loadParty(deps.prisma, actor, body.matchId);
  if (!(RATABLE as readonly string[]).includes(match.status)) {
    throw new MarketplaceError('CONFLICT', 'the shift has to be completed before it can be rated');
  }
  const now = deps.now();
  const comment = body.comment?.trim() || null;

  try {
    return await marketplaceTx(deps.prisma, async (tx) => {
      const existing = await tx.rating.findUnique({ where: { matchId_raterRole: { matchId: match.id, raterRole: side } } });
      let row: Rating;
      let status: 200 | 201;
      let version: number;
      if (existing) {
        if (now.getTime() - existing.createdAt.getTime() >= EDIT_WINDOW_MS) {
          throw new MarketplaceError('CONFLICT', 'the rating can no longer be changed');
        }
        row = await tx.rating.update({ where: { id: existing.id }, data: { stars: body.stars, comment } });
        status = 200;
        version = 2;
      } else {
        row = await tx.rating.create({
          data: { matchId: match.id, raterRole: side, stars: body.stars, comment, createdAt: now },
        });
        status = 201;
        version = 1;
      }
      await refreshAggregates(tx, match);
      await enqueue(prismaTx(tx), {
        type: 'marketplace.rating.created',
        aggregateId: row.id,
        aggregateVersion: version,
        tenantId: match.restaurantId,
        data: { matchId: match.id, stars: row.stars },
      });
      return { status, body: toRatingDto(row) };
    });
  } catch (e) {
    // Two creates for the same side at once: the loser gets the conflict, not a 500.
    if (isUniqueViolation(e)) throw new MarketplaceError('CONFLICT', 'this shift was already rated');
    throw e;
  }
}

/** GET /ratings?matchId=. Only the match's two parties can read it; each rating names its side by role only. */
export async function listRatingsForMatch(prisma: PrismaClient, actor: OfferActor, input: unknown): Promise<RatingDtoT[]> {
  const matchId = parseInput(Id, (input as { matchId?: unknown } | null | undefined)?.matchId);
  await loadParty(prisma, actor, matchId);
  const rows = await prisma.rating.findMany({ where: { matchId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  return rows.map(toRatingDto);
}
