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
  /** Throws GatewayUnavailableError on an outage (retry with the same key) or TransferRejectedError when Stripe says no. */
  createTransfer(req: TransferRequest, idempotencyKey: string): Promise<{ id: string }>;
  /** A Customer for a restaurant; metadata carries only our restaurant id (no name, no email). */
  createCustomer(restaurantId: string, idempotencyKey: string): Promise<{ id: string }>;
  /** Card SetupIntent for off-session use; returns the client secret the browser hands to Stripe Elements. */
  createSetupIntent(customerId: string, restaurantId: string, idempotencyKey: string): Promise<{ id: string; clientSecret: string }>;
  retrieveSetupIntent(id: string): Promise<SetupIntentResult>;
  /** Display data of a saved card: brand and last 4 only. */
  cardSummary(paymentMethodId: string): Promise<{ brand: string; last4: string } | null>;
}

export interface SetupIntentResult {
  id: string;
  status: string;
  customerId: string | null;
  paymentMethodId: string | null;
}

export class GatewayUnavailableError extends Error {
  constructor() {
    super('stripe unavailable');
    this.name = 'GatewayUnavailableError';
  }
}

/**
 * Stripe refused the transfer (T1303), e.g. `balance_insufficient` while the platform has no available funds. Not an
 * outage: Stripe stores this error under the idempotency key for 24 h, so the next try needs a new attempt key.
 * `code` is Stripe's error code only (never the message, which can echo account or amount details).
 */
export class TransferRejectedError extends Error {
  constructor(readonly code: string) {
    super(`stripe rejected the transfer: ${code}`);
    this.name = 'TransferRejectedError';
  }
}

/** Stripe error types where nothing was decided: retry later with the SAME idempotency key (it can never pay twice). */
const OUTAGE_TYPES = new Set([
  'StripeConnectionError',
  'StripeAPIError',
  'StripeRateLimitError',
  // The key already holds a request with other parameters (e.g. source_transaction changed after a re-charge). That
  // stored request may have succeeded, so a new key could pay twice: held like an outage, never a bump.
  'StripeIdempotencyError',
  // Our key or permissions are wrong: a configuration problem, not this transfer's.
  'StripeAuthenticationError',
  'StripePermissionError',
]);
/** Stripe error types where Stripe decided "no" (4xx): a typed rejection carrying the error code. */
const REJECTION_TYPES = new Set(['StripeInvalidRequestError', 'StripeCardError']);

/**
 * Splits a Stripe SDK error from a transfer into an outage (GatewayUnavailableError) or a rejection
 * (TransferRejectedError). Anything unknown counts as an outage: keeping the key is always the safe side.
 */
export function classifyTransferError(e: unknown): GatewayUnavailableError | TransferRejectedError {
  const err = (e ?? {}) as { type?: unknown; code?: unknown; statusCode?: unknown };
  const type = typeof err.type === 'string' ? err.type : '';
  const status = typeof err.statusCode === 'number' ? err.statusCode : undefined;
  if (OUTAGE_TYPES.has(type) || (status !== undefined && (status >= 500 || status === 429))) return new GatewayUnavailableError();
  if (REJECTION_TYPES.has(type)) {
    const code = typeof err.code === 'string' && /^[a-z0-9_]{1,64}$/.test(err.code) ? err.code : 'transfer_rejected';
    return new TransferRejectedError(code);
  }
  return new GatewayUnavailableError();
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

  async createCustomer(restaurantId: string, idempotencyKey: string): Promise<{ id: string }> {
    try {
      const c = await this.stripe.customers.create({ metadata: { restaurantId } }, { idempotencyKey });
      return { id: c.id };
    } catch {
      throw new GatewayUnavailableError();
    }
  }

  async createSetupIntent(customerId: string, restaurantId: string, idempotencyKey: string): Promise<{ id: string; clientSecret: string }> {
    try {
      const si = await this.stripe.setupIntents.create(
        { customer: customerId, usage: 'off_session', allowed_payment_method_types: ['card'], metadata: { restaurantId } },
        { idempotencyKey },
      );
      if (!si.client_secret) throw new Error('no client secret');
      return { id: si.id, clientSecret: si.client_secret };
    } catch {
      throw new GatewayUnavailableError();
    }
  }

  async retrieveSetupIntent(id: string): Promise<SetupIntentResult> {
    try {
      const si = await this.stripe.setupIntents.retrieve(id);
      const id_ = (x: string | { id: string } | null) => (typeof x === 'string' ? x : (x?.id ?? null));
      return { id: si.id, status: si.status, customerId: id_(si.customer), paymentMethodId: id_(si.payment_method) };
    } catch {
      throw new GatewayUnavailableError();
    }
  }

  async cardSummary(paymentMethodId: string): Promise<{ brand: string; last4: string } | null> {
    try {
      const pm = await this.stripe.paymentMethods.retrieve(paymentMethodId);
      return pm.card ? { brand: pm.card.brand, last4: pm.card.last4 } : null;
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
    } catch (e) {
      const out = classifyTransferError(e);
      if (out instanceof GatewayUnavailableError) {
        // Type and code only: no message, no account id, no amount.
        const err = e as { type?: unknown; code?: unknown };
        console.warn('[payments] transfer not reached', { type: String(err?.type ?? 'unknown'), code: typeof err?.code === 'string' ? err.code : null });
      }
      throw out;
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

  readonly customers: { key: string; restaurantId: string; id: string }[] = [];
  readonly setupIntents = new Map<string, SetupIntentResult & { key: string }>();
  readonly cards = new Map<string, { brand: string; last4: string }>([['pm_card_visa', { brand: 'visa', last4: '4242' }]]);
  setupUnavailable = false;

  async createCustomer(restaurantId: string, key: string): Promise<{ id: string }> {
    const known = this.customers.find((c) => c.key === key);
    if (known) return { id: known.id };
    if (this.setupUnavailable) throw new GatewayUnavailableError();
    const id = `cus_${this.tag}_${this.customers.length + 1}`;
    this.customers.push({ key, restaurantId, id });
    return { id };
  }

  async createSetupIntent(customerId: string, _restaurantId: string, key: string): Promise<{ id: string; clientSecret: string }> {
    const known = [...this.setupIntents.values()].find((s) => s.key === key);
    if (known) return { id: known.id, clientSecret: `${known.id}_secret_fake` };
    if (this.setupUnavailable) throw new GatewayUnavailableError();
    const id = `seti_${this.tag}_${this.setupIntents.size + 1}`;
    this.setupIntents.set(id, { id, key, status: 'requires_payment_method', customerId, paymentMethodId: null });
    return { id, clientSecret: `${id}_secret_fake` };
  }

  /** Simulates the browser completing card entry with Stripe Elements. */
  completeSetup(id: string, paymentMethodId = 'pm_card_visa'): void {
    const si = this.setupIntents.get(id)!;
    this.setupIntents.set(id, { ...si, status: 'succeeded', paymentMethodId });
  }

  async retrieveSetupIntent(id: string): Promise<SetupIntentResult> {
    const si = this.setupIntents.get(id);
    if (!si) throw new GatewayUnavailableError();
    return { id: si.id, status: si.status, customerId: si.customerId, paymentMethodId: si.paymentMethodId };
  }

  async cardSummary(paymentMethodId: string): Promise<{ brand: string; last4: string } | null> {
    return this.cards.get(paymentMethodId) ?? null;
  }

  /** Rejections replayed per key, like Stripe stores an error under its idempotency key. */
  readonly rejectedKeys = new Map<string, string>();
  /** When set, a new transfer key is rejected with this Stripe code (e.g. 'balance_insufficient'). */
  transferRejection: string | null = null;
  readonly transferKeysTried: string[] = [];

  async createTransfer(req: TransferRequest, key: string): Promise<{ id: string }> {
    this.transferKeysTried.push(key);
    const known = this.transfers.find((t) => t.key === key);
    if (known) return { id: known.id };
    const rejected = this.rejectedKeys.get(key);
    if (rejected) throw new TransferRejectedError(rejected);
    if (this.transferUnavailable) throw new GatewayUnavailableError();
    if (this.transferRejection) {
      this.rejectedKeys.set(key, this.transferRejection);
      throw new TransferRejectedError(this.transferRejection);
    }
    const id = `tr_${this.tag}_${this.transfers.length + 1}`;
    this.transfers.push({ key, req, id });
    return { id };
  }
}
