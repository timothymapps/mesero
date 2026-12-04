// Stripe platform webhook (T803; setup_intent.succeeded T804, docs/payments.md §7). The route verified the raw body before anything here runs.
//
// Ordering: the PaymentIntent is re-read from Stripe (never the event snapshot), then applied through the same
// forward-only guarded steps as the synchronous path, so an old or out-of-order event cannot move a payment back.
// Dedupe: a known event id is skipped. The id is recorded AFTER the effect, because the effect spans several
// guarded transactions; a crash in between only means a redelivery re-runs steps that are already no-ops.
import type { PrismaClient } from '../../generated/prisma/client';
import { isUniqueViolation, PaymentsError } from '../../server/errors';
import { GatewayUnavailableError } from '../payments/gateway';
import { paymentsTx } from '../../lib/tx';
import { raiseAlert } from '../payments/alerts';
import { applySetupSucceeded } from '../payments/methods';
import { applyIntent, applyRefund, settleTransfer, type PaymentDeps } from '../payments/payments';

export interface PlatformEvent {
  id: string;
  type: string;
  data: { object: unknown };
}

export type PlatformEventOutcome = 'applied' | 'duplicate' | 'ignored' | 'recorded';

const INTENT_EVENTS = new Set([
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'payment_intent.requires_action',
  'payment_intent.processing',
  'payment_intent.canceled',
]);

type Obj = { id?: unknown; metadata?: { paymentId?: unknown } | null; payment_intent?: unknown; amount_refunded?: unknown };

/** Our payment for a Stripe object: by its stored intent id, else by the paymentId we put in its metadata. */
async function paymentFor(prisma: PrismaClient, intentId: string | undefined, metadataPaymentId: unknown) {
  if (intentId) {
    const byIntent = await prisma.payment.findUnique({ where: { stripePaymentIntentId: intentId } });
    if (byIntent) return byIntent;
  }
  if (typeof metadataPaymentId !== 'string') return null;
  const byId = await prisma.payment.findUnique({ where: { id: metadataPaymentId } }).catch(() => null);
  // An intent we never stored can only adopt a payment that has no intent yet.
  return byId && (byId.stripePaymentIntentId === null || byId.stripePaymentIntentId === intentId) ? byId : null;
}

async function effect(deps: PaymentDeps, event: PlatformEvent): Promise<'applied' | 'ignored' | 'recorded'> {
  const o = (event.data?.object ?? {}) as Obj;

  if (INTENT_EVENTS.has(event.type)) {
    const intentId = typeof o.id === 'string' ? o.id : undefined;
    if (!intentId) return 'ignored';
    const p = await paymentFor(deps.prisma, intentId, o.metadata?.paymentId);
    if (!p) return 'ignored';
    const fresh = await deps.stripe.retrieveIntent(intentId);
    await applyIntent(deps, p.id, fresh);
    return 'applied';
  }

  if (event.type === 'charge.refunded') {
    const intentId = typeof o.payment_intent === 'string' ? o.payment_intent : undefined;
    const refunded = typeof o.amount_refunded === 'number' ? o.amount_refunded : 0;
    if (!intentId) return 'ignored';
    return (await applyRefund(deps, intentId, refunded)) === 'refunded' ? 'applied' : 'ignored';
  }

  if (event.type === 'charge.dispute.created') {
    // A chargeback is handled by a person (respond in the Stripe Dashboard); we only raise the alert.
    const intentId = typeof o.payment_intent === 'string' ? o.payment_intent : undefined;
    const p = intentId ? await deps.prisma.payment.findUnique({ where: { stripePaymentIntentId: intentId } }) : null;
    if (!p) return 'ignored';
    await paymentsTx(deps.prisma, (tx) => raiseAlert(tx, 'CHARGEBACK', p));
    return 'applied';
  }

  if (event.type === 'setup_intent.succeeded') {
    // Re-read inside applySetupSucceeded; the customer must be one of ours.
    if (typeof o.id !== 'string') return 'ignored';
    return (await applySetupSucceeded(deps, o.id)) === 'saved' ? 'applied' : 'ignored';
  }

  if (event.type === 'transfer.created') {
    // Normally already stored synchronously. After a crash between Stripe and our write, settleTransfer repeats
    // the call with the same idempotency key, gets the same transfer back and records it (L4) exactly once.
    const p = await paymentFor(deps.prisma, undefined, o.metadata?.paymentId);
    if (!p || p.stripeTransferId) return 'ignored';
    await settleTransfer(deps, p.id);
    return 'applied';
  }

  return 'recorded';
}

export async function applyPlatformEvent(deps: PaymentDeps, event: PlatformEvent): Promise<PlatformEventOutcome> {
  if (await deps.prisma.stripeEvent.findUnique({ where: { id: event.id } })) return 'duplicate';
  let outcome: 'applied' | 'ignored' | 'recorded';
  try {
    outcome = await effect(deps, event);
  } catch (e) {
    // Not recorded: Stripe redelivers. No Stripe text in the response.
    if (e instanceof GatewayUnavailableError) throw new PaymentsError('UNAVAILABLE');
    throw e;
  }
  try {
    await deps.prisma.stripeEvent.create({ data: { id: event.id, type: event.type, source: 'PLATFORM' } });
  } catch (e) {
    if (isUniqueViolation(e)) return 'duplicate';
    throw e;
  }
  return outcome;
}
