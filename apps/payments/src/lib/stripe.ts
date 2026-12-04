// The Stripe client (T801). TEST MODE ONLY until G6: a live key is refused here as well as by packages/env, so a
// misconfigured deployment fails closed instead of moving real money. Every Stripe write must pass an
// idempotency key from stripeIdempotencyKey(): the same logical operation always sends the same key.
import Stripe from 'stripe';

export class StripeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StripeConfigError';
  }
}

/** True for keys Stripe uses in live mode (secret and restricted). */
export function isLiveKey(key: string): boolean {
  return /^(sk|rk)_live_/.test(key);
}

export function stripeClient(cfg: { STRIPE_SECRET_KEY?: string; STRIPE_LIVE_MODE_ALLOWED: boolean }): Stripe {
  const key = cfg.STRIPE_SECRET_KEY;
  if (!key) throw new StripeConfigError('STRIPE_SECRET_KEY is not set');
  if (isLiveKey(key) && !cfg.STRIPE_LIVE_MODE_ALLOWED) throw new StripeConfigError('live Stripe key refused (test mode only)');
  return new Stripe(key, { maxNetworkRetries: 2, timeout: 10_000, appInfo: { name: 'mesero-payments' } });
}

/**
 * The idempotency key for one Stripe write: `<operation>:<subject id>[:<attempt>]`. The subject is our own id
 * (payment, restaurant, user), never user input. Bump `attempt` only for a deliberate new try (a charge retried
 * after the restaurant fixed its card), never on a network retry.
 */
export function stripeIdempotencyKey(operation: 'customer' | 'setup_intent' | 'account' | 'charge' | 'transfer' | 'refund', subjectId: string, attempt = 0): string {
  if (!/^[0-9a-zA-Z_-]{1,100}$/.test(subjectId)) throw new Error('invalid idempotency subject');
  return attempt > 0 ? `mesero:${operation}:${subjectId}:${attempt}` : `mesero:${operation}:${subjectId}`;
}
