import { describe, expect, it } from 'vitest';
import { isLiveKey, stripeClient, StripeConfigError, stripeIdempotencyKey } from './stripe';

describe('stripe client guard (test mode only)', () => {
  it('refuses a missing key and live keys unless live mode is explicitly allowed', () => {
    expect(() => stripeClient({ STRIPE_LIVE_MODE_ALLOWED: false })).toThrow(StripeConfigError);
    expect(() => stripeClient({ STRIPE_SECRET_KEY: 'sk_live_abc', STRIPE_LIVE_MODE_ALLOWED: false })).toThrow(/live Stripe key refused/);
    expect(() => stripeClient({ STRIPE_SECRET_KEY: 'rk_live_abc', STRIPE_LIVE_MODE_ALLOWED: false })).toThrow(/live/);
    expect(stripeClient({ STRIPE_SECRET_KEY: 'sk_test_abc', STRIPE_LIVE_MODE_ALLOWED: false })).toBeTruthy();
    expect(isLiveKey('sk_test_live_lookalike')).toBe(false);
  });

  it('idempotency keys are deterministic per operation and subject, and refuse odd subjects', () => {
    const id = '0b6f6f1e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
    expect(stripeIdempotencyKey('charge', id)).toBe(`mesero:charge:${id}`);
    expect(stripeIdempotencyKey('charge', id)).toBe(stripeIdempotencyKey('charge', id));
    expect(stripeIdempotencyKey('charge', id, 2)).toBe(`mesero:charge:${id}:2`);
    expect(stripeIdempotencyKey('transfer', id)).not.toBe(stripeIdempotencyKey('charge', id));
    expect(() => stripeIdempotencyKey('charge', 'a b')).toThrow();
    expect(() => stripeIdempotencyKey('charge', '')).toThrow();
  });
});
