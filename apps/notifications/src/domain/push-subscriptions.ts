// Browser push subscriptions (T701). POST /api/v1/push-subscriptions and DELETE (same path) act on the caller only.
// Endpoints must be https URLs on a known push service (isPushServiceEndpoint). A user keeps at most MAX_SUBSCRIPTIONS; the oldest
// registration is dropped when a new one would exceed that.
import { DeletePushSubscriptionBody, PushSubscriptionBody } from '@mesero/contracts';
import type { PrismaClient } from '../generated/prisma/client';
import { NotificationsError, parseInput } from '../server/errors';

export const MAX_SUBSCRIPTIONS = 10;

/**
 * The push services browsers actually hand out endpoints for (Chrome/Edge via FCM, Firefox, Safari/Apple, Windows).
 * The server POSTs to the endpoint, so any other host would let a caller aim this service at an arbitrary URL.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false;
  return PUSH_HOSTS.some((h) => h.test(url.hostname));
}

export async function subscribe(prisma: PrismaClient, userId: string, input: unknown): Promise<void> {
  const body = parseInput(PushSubscriptionBody, input);
  if (!isPushServiceEndpoint(body.endpoint)) {
    throw new NotificationsError('VALIDATION', 'endpoint must be a known push service', { endpoint: 'not a push service' });
  }
  await prisma.$transaction(async (tx) => {
    // Re-registering refreshes createdAt, so "oldest" means least recently registered and the row just written
    // is never the one trimmed.
    const now = new Date();
    const row = await tx.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: { userId, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, createdAt: now },
      update: { userId, p256dh: body.keys.p256dh, auth: body.keys.auth, createdAt: now },
      select: { id: true },
    });
    const others = await tx.pushSubscription.findMany({
      where: { userId, id: { not: row.id } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const excess = others.length - (MAX_SUBSCRIPTIONS - 1);
    if (excess > 0) {
      await tx.pushSubscription.deleteMany({ where: { id: { in: others.slice(0, excess).map((o) => o.id) } } });
    }
  });
}

export async function unsubscribe(prisma: PrismaClient, userId: string, input: unknown): Promise<void> {
  const body = parseInput(DeletePushSubscriptionBody, input);
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint: body.endpoint } });
}
