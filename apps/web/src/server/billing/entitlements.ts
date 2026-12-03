// Entitlements (T209). While SUBSCRIPTION_REQUIRED=false every restaurant has everything (acquisition mode).
import type { PrismaClient } from '../../generated/prisma/client';

export const FEATURES = ['scheduling', 'hiring', 'marketplace_posting', 'reports'] as const;
export type Feature = (typeof FEATURES)[number];

const ENTITLED_STATUSES = new Set(['active', 'trialing']);

/** Stripe subscription statuses that grant access. past_due/unpaid/canceled/incomplete do not. */
export function isEntitledStatus(status: string | null | undefined): boolean {
  return status != null && ENTITLED_STATUSES.has(status);
}

export async function hasEntitlement(
  prisma: Pick<PrismaClient, 'subscription'>,
  restaurantId: string,
  // Every feature is in every tier today; the parameter keeps call sites ready for tier-specific gating.
  _feature: Feature,
  opts: { subscriptionRequired: boolean },
): Promise<boolean> {
  if (!opts.subscriptionRequired) return true;
  const sub = await prisma.subscription.findUnique({ where: { restaurantId }, select: { status: true } });
  return isEntitledStatus(sub?.status);
}
