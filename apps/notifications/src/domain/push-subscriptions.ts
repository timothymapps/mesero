// Browser push subscriptions (T701). POST /api/v1/push-subscriptions and DELETE (same path) act on the caller only.
// Endpoints are the push service's URLs: they must be https. A user keeps at most MAX_SUBSCRIPTIONS; the oldest
// registration is dropped when a new one would exceed that.
import { DeletePushSubscriptionBody, PushSubscriptionBody } from '@mesero/contracts';
import type { PrismaClient } from '../generated/prisma/client';
import { NotificationsError, parseInput } from '../server/errors';

export const MAX_SUBSCRIPTIONS = 10;

export async function subscribe(prisma: PrismaClient, userId: string, input: unknown): Promise<void> {
  const body = parseInput(PushSubscriptionBody, input);
  if (new URL(body.endpoint).protocol !== 'https:') {
    throw new NotificationsError('VALIDATION', 'endpoint must be https', { endpoint: 'must be https' });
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
