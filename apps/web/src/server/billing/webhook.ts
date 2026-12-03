// Stripe subscription webhooks (T209). Rules:
// - Dedupe by Stripe event id (StripeEvent row written in the same transaction as the change).
// - Never trust the event body for state: re-fetch the subscription, so out-of-order or stale events can't
//   regress it (E13).
// - Only the Subscription row changes. Memberships and roles are NEVER touched (E14).
import type Stripe from 'stripe';
import type { PrismaClient } from '../../generated/prisma/client';
import { isEntitledStatus } from './entitlements';
import { seatLimitForPrice, type PriceConfig } from './plans';

export const HANDLED_EVENTS = new Set([
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
]);

export type WebhookOutcome = 'processed' | 'duplicate' | 'ignored';

export interface StripeLike {
  subscriptions: { retrieve(id: string): Promise<Stripe.Subscription | Stripe.Response<Stripe.Subscription>> };
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  v == null ? null : typeof v === 'string' ? v : v.id;

/** The subscription id an event refers to, or null if the event isn't about a subscription. */
export function subscriptionIdOf(event: Stripe.Event): string | null {
  const obj = event.data.object as unknown as Record<string, unknown>;
  switch (event.type) {
    case 'checkout.session.completed': {
      const s = event.data.object;
      return s.mode === 'subscription' ? idOf(s.subscription) : null;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return event.data.object.id;
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const inv = event.data.object;
      // API ≥ 2025-03-31: parent.subscription_details.subscription; older payloads: invoice.subscription.
      return idOf(inv.parent?.subscription_details?.subscription) ?? idOf(obj.subscription as string | null);
    }
    default:
      return null;
  }
}

function periodEnd(sub: Stripe.Subscription): Date | null {
  const ends = sub.items.data.map((i) => i.current_period_end).filter((n): n is number => typeof n === 'number');
  return ends.length ? new Date(Math.max(...ends) * 1000) : null;
}

export async function handleStripeEvent(
  prisma: PrismaClient,
  stripe: StripeLike,
  event: Stripe.Event,
  prices: PriceConfig,
): Promise<WebhookOutcome> {
  if (!HANDLED_EVENTS.has(event.type)) return 'ignored';
  if (await prisma.stripeEvent.findUnique({ where: { id: event.id }, select: { id: true } })) return 'duplicate';

  const subId = subscriptionIdOf(event);
  const sub = subId ? await stripe.subscriptions.retrieve(subId) : null;
  const restaurantId = sub?.metadata?.restaurantId;

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.stripeEvent.create({ data: { id: event.id, type: event.type } });
      if (!sub || !restaurantId) return 'ignored';
      if (!(await tx.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } }))) return 'ignored';

      const priceId = sub.items.data[0]?.price.id ?? '';
      const data = {
        status: sub.status,
        priceId,
        seatLimit: seatLimitForPrice(priceId, prices),
        currentPeriodEnd: periodEnd(sub),
      };
      const elsewhere = await tx.subscription.findUnique({ where: { stripeSubscriptionId: sub.id } });
      // Subscriptions never move between restaurants; a metadata mismatch is ignored, not applied.
      if (elsewhere && elsewhere.restaurantId !== restaurantId) return 'ignored';
      const current = await tx.subscription.findUnique({ where: { restaurantId } });
      if (current && current.stripeSubscriptionId !== sub.id) {
        // A different (older/newer) subscription for the same restaurant: never let a non-entitled one
        // replace an entitled one (e.g. the old subscription's `deleted` after an upgrade to a new one).
        if (isEntitledStatus(current.status) && !isEntitledStatus(sub.status)) return 'ignored';
      }
      await tx.subscription.upsert({
        where: { restaurantId },
        create: { restaurantId, stripeSubscriptionId: sub.id, ...data },
        update: { stripeSubscriptionId: sub.id, ...data },
      });
      return 'processed';
    });
  } catch (e) {
    // Two deliveries of the same event racing: the loser hits the StripeEvent primary key. Any other
    // unique violation is a real error and must surface (5xx → Stripe retries), never be swallowed.
    if ((e as { code?: string }).code === 'P2002') {
      const recorded = await prisma.stripeEvent.findUnique({ where: { id: event.id }, select: { id: true } });
      if (recorded) return 'duplicate';
    }
    throw e;
  }
}
