// What the payment flow needs from Stripe (T803), as a narrow interface so tests use FakeStripe and never the
// network. StripeGateway is the real implementation over the official SDK. Every write takes an idempotency key
// from stripeIdempotencyKey(). Stripe error messages never leave this file (they can echo card details).
import type Stripe from 'stripe';

export interface IntentResult {
  id: string;
  /** Stripe's PaymentIntent status (succeeded, processing, requires_action, requires_payment_method, canceled, …). */
  status: string;
  chargeId: string | null;
  amountCents: number;
  /** Decline or error code when the last attempt failed (e.g. card_declined, insufficient_funds). */
  failureCode: string | null;
}

export interface ChargeRequest {
  amountCents: number;
  customerId: string;
  paymentMethodId: string;
  paymentId: string;
  matchId: string;
}

export interface TransferRequest {
  amountCents: number;
  destinationAccountId: string;
  paymentId: string;
  /** The succeeded charge funding it; null when the platform pays from its balance (failed-charge policy). */
  sourceChargeId: string | null;
}

export interface PaymentsGateway {
  /** Off-session charge. A declined card resolves (status requires_payment_method + failureCode), it does not throw. */
  createCharge(req: ChargeRequest, idempotencyKey: string): Promise<IntentResult>;
  retrieveIntent(intentId: string): Promise<IntentResult>;
  /** Stripe's processing fee for a charge, or null while the balance transaction is not ready. */
  chargeFee(chargeId: string): Promise<number | null>;
  createTransfer(req: TransferRequest, idempotencyKey: string): Promise<{ id: string }>;
}

export class GatewayUnavailableError extends Error {
  constructor() {
    super('stripe unavailable');
    this.name = 'GatewayUnavailableError';
  }
}

function toIntent(pi: Stripe.PaymentIntent): IntentResult {
  const charge = pi.latest_charge;
  return {
    id: pi.id,
    status: pi.status,
    chargeId: typeof charge === 'string' ? charge : (charge?.id ?? null),
    amountCents: pi.amount,
    failureCode: pi.last_payment_error ? (pi.last_payment_error.decline_code ?? pi.last_payment_error.code ?? 'payment_failed') : null,
  };
}

export class StripeGateway implements PaymentsGateway {
  constructor(private readonly stripe: Stripe) {}

  async createCharge(req: ChargeRequest, idempotencyKey: string): Promise<IntentResult> {
    try {
      const pi = await this.stripe.paymentIntents.create(
        {
          amount: req.amountCents,
          currency: 'usd',
          customer: req.customerId,
          payment_method: req.paymentMethodId,
          off_session: true,
          confirm: true,
          transfer_group: req.paymentId,
          metadata: { paymentId: req.paymentId, matchId: req.matchId },
        },
        { idempotencyKey },
      );
      return toIntent(pi);
    } catch (e) {
      // A decline or an authentication requirement comes back as an error that carries the PaymentIntent.
      const raw = (e as { raw?: { payment_intent?: Stripe.PaymentIntent } }).raw;
      if (raw?.payment_intent) return toIntent(raw.payment_intent);
      throw new GatewayUnavailableError();
    }
  }

  async retrieveIntent(intentId: string): Promise<IntentResult> {
    try {
      return toIntent(await this.stripe.paymentIntents.retrieve(intentId));
    } catch {
      throw new GatewayUnavailableError();
    }
  }

  async chargeFee(chargeId: string): Promise<number | null> {
    try {
      const charge = await this.stripe.charges.retrieve(chargeId, { expand: ['balance_transaction'] });
      const bt = charge.balance_transaction;
      return bt && typeof bt !== 'string' ? bt.fee : null;
    } catch {
      throw new GatewayUnavailableError();
    }
  }

  async createTransfer(req: TransferRequest, idempotencyKey: string): Promise<{ id: string }> {
    try {
      const t = await this.stripe.transfers.create(
        {
          amount: req.amountCents,
          currency: 'usd',
          destination: req.destinationAccountId,
          transfer_group: req.paymentId,
          ...(req.sourceChargeId ? { source_transaction: req.sourceChargeId } : {}),
          metadata: { paymentId: req.paymentId },
        },
        { idempotencyKey },
      );
      return { id: t.id };
    } catch {
      throw new GatewayUnavailableError();
    }
  }
}

/**
 * Test double with Stripe's idempotency semantics: the same key returns the same object and charges once.
 * `nextCharge` sets how the next new charge resolves.
 */
export class FakeStripe implements PaymentsGateway {
  readonly intents = new Map<string, IntentResult>();
  readonly charges: { key: string; req: ChargeRequest }[] = [];
  readonly transfers: { key: string; req: TransferRequest; id: string }[] = [];
  private byKey = new Map<string, string>();
  nextCharge: 'succeeded' | 'declined' | 'requires_action' | 'unavailable' = 'succeeded';
  /** Ids look like Stripe's and are unique per instance (tests share one database). */
  readonly tag = Math.random().toString(36).slice(2, 8);
  fee = 291;
  transferUnavailable = false;

  async createCharge(req: ChargeRequest, key: string): Promise<IntentResult> {
    const known = this.byKey.get(key);
    if (known) return this.intents.get(known)!;
    if (this.nextCharge === 'unavailable') throw new GatewayUnavailableError();
    const n = this.charges.length + 1;
    const id = `pi_${this.tag}_${n}`;
    const intent: IntentResult =
      this.nextCharge === 'succeeded'
        ? { id, status: 'succeeded', chargeId: `ch_${this.tag}_${n}`, amountCents: req.amountCents, failureCode: null }
        : this.nextCharge === 'declined'
          ? { id, status: 'requires_payment_method', chargeId: `ch_${this.tag}_${n}`, amountCents: req.amountCents, failureCode: 'card_declined' }
          : { id, status: 'requires_action', chargeId: null, amountCents: req.amountCents, failureCode: null };
    this.charges.push({ key, req });
    this.byKey.set(key, id);
    this.intents.set(id, intent);
    return intent;
  }

  /** Simulates the restaurant completing authentication, or Stripe changing the intent. */
  setIntent(id: string, patch: Partial<IntentResult>): void {
    this.intents.set(id, { ...this.intents.get(id)!, ...patch });
  }

  async retrieveIntent(id: string): Promise<IntentResult> {
    const i = this.intents.get(id);
    if (!i) throw new GatewayUnavailableError();
    return i;
  }

  async chargeFee(): Promise<number | null> {
    return this.fee;
  }

  async createTransfer(req: TransferRequest, key: string): Promise<{ id: string }> {
    const known = this.transfers.find((t) => t.key === key);
    if (known) return { id: known.id };
    if (this.transferUnavailable) throw new GatewayUnavailableError();
    const id = `tr_${this.tag}_${this.transfers.length + 1}`;
    this.transfers.push({ key, req, id });
    return { id };
  }
}
