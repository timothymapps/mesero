import type { FeedDeps } from './deps';
import { buildFeedIcs, FEED_MAX_EVENTS, FEED_WINDOW_FUTURE_DAYS, FEED_WINDOW_PAST_DAYS } from './ics';
import { generateFeedToken, hashFeedToken } from './token';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Issues a new feed token for the user, replacing any previous one (its URL stops working).
 * Returns the raw token: this is the only place it exists outside the caller's hands.
 */
export async function issueFeedToken(deps: FeedDeps, userId: string): Promise<{ url: string }> {
  const token = generateFeedToken();
  const tokenHash = hashFeedToken(token, deps.pepper);
  const now = deps.now();
  await deps.prisma.feedToken.upsert({
    where: { userId },
    create: { userId, tokenHash, createdAt: now },
    update: { tokenHash, createdAt: now },
  });
  return { url: `${deps.appUrl.replace(/\/+$/, '')}/api/feed/${token}` };
}

export async function revokeFeedToken(deps: FeedDeps, userId: string): Promise<void> {
  await deps.prisma.feedToken.deleteMany({ where: { userId } });
}

/**
 * The feed body for a raw token, or null when the token is unknown. Null covers every failure the caller
 * must not distinguish (no hint whether a token ever existed).
 */
export async function feedForToken(deps: FeedDeps, token: string): Promise<string | null> {
  const tokenHash = hashFeedToken(token, deps.pepper);
  const row = await deps.prisma.feedToken.findUnique({ where: { tokenHash }, select: { userId: true } });
  if (!row) return null;

  const now = deps.now();
  const from = new Date(now.getTime() - FEED_WINDOW_PAST_DAYS * DAY_MS);
  const to = new Date(now.getTime() + FEED_WINDOW_FUTURE_DAYS * DAY_MS);
  const blocks = await deps.prisma.occupancyBlock.findMany({
    where: { userId: row.userId, kind: 'SHIFT', sourceId: { not: null }, startAt: { lt: to }, endAt: { gt: from } },
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    take: FEED_MAX_EVENTS,
    select: { sourceId: true, startAt: true, endAt: true, restaurantId: true },
  });
  const restaurantIds = [...new Set(blocks.map((b) => b.restaurantId).filter((id): id is string => !!id))];
  const refs = restaurantIds.length
    ? await deps.prisma.restaurantRef.findMany({
        where: { restaurantId: { in: restaurantIds } },
        select: { restaurantId: true, name: true },
      })
    : [];
  const names = new Map(refs.map((r) => [r.restaurantId, r.name]));

  return buildFeedIcs(
    blocks.map((b) => ({ sourceId: b.sourceId as string, startAt: b.startAt, endAt: b.endAt, restaurantId: b.restaurantId })),
    names,
    now,
  );
}
