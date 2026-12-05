// Server-side reads for the ratings pages (T611). A failed Marketplace read becomes null (the page shows its
// unavailable state); anything else is a bug and is rethrown.
import type { MatchDto, RatingDto } from '@mesero/contracts';
import { db } from 'lib/db';
import { marketplace, ServiceError, ServiceUnavailableError, type CallContext } from 'server/clients';

function unavailableOrThrow(e: unknown): null {
  if (e instanceof ServiceError || e instanceof ServiceUnavailableError) return null;
  throw e;
}

export async function loadMatches(
  ctx: CallContext,
  q: { role: 'worker' | 'restaurant'; status?: 'CONFIRMED' | 'COMPLETED' },
): Promise<MatchDto[] | null> {
  try {
    return await marketplace().listMatches(ctx, q);
  } catch (e) {
    return unavailableOrThrow(e);
  }
}

/**
 * Restaurant names for the given ids, read from Core (the restaurant's own table; Marketplace keeps no name). Only
 * `id` and `name` are selected.
 */
export async function loadRestaurantNames(restaurantIds: readonly string[]): Promise<Record<string, string>> {
  const ids = [...new Set(restaurantIds)];
  if (ids.length === 0) return {};
  const rows = await db().restaurant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

/** The caller's own rating for each match (by side). A failed read leaves that match unrated in the view. */
export async function loadOwnRatings(
  ctx: CallContext,
  matchIds: readonly string[],
  side: 'WORKER' | 'RESTAURANT',
): Promise<Record<string, RatingDto | null>> {
  const out: Record<string, RatingDto | null> = {};
  for (const matchId of matchIds) {
    try {
      const ratings = await marketplace().ratingsForMatch(ctx, matchId);
      out[matchId] = ratings.find((r) => r.raterRole === side) ?? null;
    } catch (e) {
      unavailableOrThrow(e);
      out[matchId] = null;
    }
  }
  return out;
}
