// Restaurant payment methods (T804 prep, docs/payments.md §3). The card itself goes from the browser straight to
// Stripe Elements; we only ever hold Stripe ids. A restaurant is identified by the token's tenant (Core only issues
// payments:write for a restaurant to its owners and managers).
import { randomInt } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client';
import { stripeIdempotencyKey } from '../../lib/stripe';
import { isUniqueViolation, PaymentsError } from '../../server/errors';
import { GatewayUnavailableError, type PaymentsGateway } from './gateway';
import { charge, type PaymentActor, type PaymentDeps } from './payments';

/** Retries per failed payment, counting the first charge (a card update can retry it this many times). */
export const MAX_CHARGE_ATTEMPTS = 5;

function restaurantOf(actor: PaymentActor, scope: 'payments:read' | 'payments:write'): string {
  if (!actor.tenantId) throw new PaymentsError('FORBIDDEN_TENANT');
  if (!actor.scopes.includes(scope)) throw new PaymentsError('FORBIDDEN');
  return actor.tenantId;
}

async function viaStripe<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof GatewayUnavailableError) throw new PaymentsError('UNAVAILABLE');
    throw e;
  }
}

/** The restaurant's Stripe Customer, created once (idempotency key + unique row; a racing request reuses it). */
async function ensureCustomer(prisma: PrismaClient, stripe: PaymentsGateway, restaurantId: string): Promise<string> {
  const known = await prisma.customerRef.findUnique({ where: { restaurantId } });
  if (known) return known.stripeCustomerId;
  const c = await viaStripe(() => stripe.createCustomer(restaurantId, stripeIdempotencyKey('customer', restaurantId)));
  try {
    await prisma.customerRef.create({ data: { restaurantId, stripeCustomerId: c.id } });
    return c.id;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    return (await prisma.customerRef.findUniqueOrThrow({ where: { restaurantId } })).stripeCustomerId;
  }
}

/** POST /payment-methods/setup → { clientSecret } for Stripe Elements. A new SetupIntent per call. */
export async function startSetup(deps: Pick<PaymentDeps, 'prisma' | 'stripe'>, actor: PaymentActor): Promise<{ clientSecret: string }> {
  const restaurantId = restaurantOf(actor, 'payments:write');
  const customerId = await ensureCustomer(deps.prisma, deps.stripe, restaurantId);
  // Each visit is a deliberate new setup; the random attempt only keeps keys distinct between visits.
  const key = stripeIdempotencyKey('setup_intent', restaurantId, randomInt(1, 2 ** 47));
  const si = await viaStripe(() => deps.stripe.createSetupIntent(customerId, restaurantId, key));
  return { clientSecret: si.clientSecret };
}

/**
 * A completed SetupIntent becomes the restaurant's default card, then its failed charges are retried (P8). Re-read
 * from Stripe; the intent's customer must be this restaurant's customer (or, from the webhook, any known customer).
 * `restaurantId` set = the browser reported it (POST /payment-methods/confirm); unset = the webhook.
 */
export async function applySetupSucceeded(
  deps: PaymentDeps,
  setupIntentId: string,
  restaurantId?: string,
): Promise<'saved' | 'ignored'> {
  const si = await viaStripe(() => deps.stripe.retrieveSetupIntent(setupIntentId));
  if (si.status !== 'succeeded' || !si.customerId || !si.paymentMethodId) return 'ignored';
  const ref = await deps.prisma.customerRef.findUnique({ where: { stripeCustomerId: si.customerId } });
  if (!ref || (restaurantId !== undefined && ref.restaurantId !== restaurantId)) return 'ignored';
  if (ref.defaultPaymentMethodId !== si.paymentMethodId) {
    await deps.prisma.customerRef.update({ where: { restaurantId: ref.restaurantId }, data: { defaultPaymentMethodId: si.paymentMethodId } });
  }
  await retryFailedCharges(deps, ref.restaurantId);
  return 'saved';
}

/** POST /payment-methods/confirm { setupIntentId }: the browser's report after Elements confirmed the setup. */
export async function confirmSetup(deps: PaymentDeps, actor: PaymentActor, setupIntentId: unknown): Promise<'saved' | 'ignored'> {
  const restaurantId = restaurantOf(actor, 'payments:write');
  if (typeof setupIntentId !== 'string' || !/^seti_[0-9A-Za-z_]{1,200}$/.test(setupIntentId)) {
    throw new PaymentsError('VALIDATION', 'invalid setupIntentId', { setupIntentId: 'invalid' });
  }
  return applySetupSucceeded(deps, setupIntentId, restaurantId);
}

/**
 * FAILED → PENDING (attempt + 1) → charge, for each failed payment of the restaurant still under the attempt cap.
 * The worker was already paid (failed-charge policy) and settleTransfer skips paid payments, so a success here only
 * settles the receivable (L2) and lifts the posting hold (charge.succeeded).
 */
export async function retryFailedCharges(deps: PaymentDeps, restaurantId: string): Promise<number> {
  const failed = await deps.prisma.payment.findMany({
    where: { restaurantId, status: 'FAILED', writtenOffAt: null, chargeAttempt: { lt: MAX_CHARGE_ATTEMPTS - 1 } },
    orderBy: { shiftEndAt: 'asc' },
    take: 50,
  });
  let retried = 0;
  for (const p of failed) {
    const r = await deps.prisma.payment.updateMany({
      where: { id: p.id, version: p.version, status: 'FAILED', writtenOffAt: null },
      data: { status: 'PENDING', stripePaymentIntentId: null, failureCode: null, chargeAttempt: { increment: 1 }, version: { increment: 1 } },
    });
    if (r.count !== 1) continue;
    await charge(deps, p.id);
    retried++;
  }
  return retried;
}

/** GET /payment-methods → { brand, last4 } of the default card, or null. */
export async function defaultCard(deps: Pick<PaymentDeps, 'prisma' | 'stripe'>, actor: PaymentActor) {
  const restaurantId = restaurantOf(actor, 'payments:read');
  const ref = await deps.prisma.customerRef.findUnique({ where: { restaurantId } });
  if (!ref?.defaultPaymentMethodId) return null;
  return viaStripe(() => deps.stripe.cardSummary(ref.defaultPaymentMethodId!));
}
