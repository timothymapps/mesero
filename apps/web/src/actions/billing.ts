'use server';
// Owner starts a Stripe Checkout for a restaurant subscription (T209; UI in T210).
// Refused while SUBSCRIPTION_REQUIRED=false so nobody can be charged during the free launch.
import { z } from 'zod';
import { db } from 'lib/db';
import { env } from 'lib/env';
import { AuthzError, requireOwner } from '../server/authz';
import { getStripe } from '../server/billing/stripe';
import { priceIdFor, TIERS } from '../server/billing/plans';

export type CheckoutResult = { ok: true; url: string } | { ok: false; code: string };

const Input = z.object({ restaurantId: z.string().min(1).max(64), tier: z.enum(TIERS) });

export async function startCheckout(input: unknown): Promise<CheckoutResult> {
  const cfg = env();
  if (!cfg.SUBSCRIPTION_REQUIRED) return { ok: false, code: 'BILLING_DISABLED' };
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };
  const { restaurantId, tier } = parsed.data;

  let userId: string;
  try {
    userId = (await requireOwner(restaurantId)).user.id;
  } catch (e) {
    if (e instanceof AuthzError) return { ok: false, code: 'FORBIDDEN' };
    throw e;
  }

  const stripe = getStripe();
  const prisma = db();
  let account = await prisma.billingAccount.findUnique({ where: { ownerUserId: userId } });
  if (!account) {
    // No email/phone sent to Stripe: Checkout collects billing details itself.
    const customer = await stripe.customers.create(
      { metadata: { userId } },
      { idempotencyKey: `customer-create-${userId}` },
    );
    account = await prisma.billingAccount.upsert({
      where: { ownerUserId: userId },
      create: { ownerUserId: userId, stripeCustomerId: customer.id },
      update: {},
    });
  }

  const base = cfg.APP_URL.replace(/\/$/, '');
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: account.stripeCustomerId,
    line_items: [{ price: priceIdFor(tier, cfg), quantity: 1 }],
    client_reference_id: restaurantId,
    metadata: { restaurantId },
    subscription_data: { metadata: { restaurantId } },
    success_url: `${base}/billing?restaurant=${encodeURIComponent(restaurantId)}&checkout=success`,
    cancel_url: `${base}/billing?restaurant=${encodeURIComponent(restaurantId)}&checkout=cancelled`,
  });
  if (!session.url) return { ok: false, code: 'STRIPE_ERROR' };
  return { ok: true, url: session.url };
}
