// Signature verification with real Stripe-signed fixtures (no network).
import Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'whsec_test_fixture_secret';
const stripe = new Stripe('sk_test_dummy_for_signature_tests');
const handler = vi.hoisted(() => vi.fn(async () => 'processed' as const));

vi.mock('server-only', () => ({}));
vi.mock('lib/env', () => ({ env: () => ({ STRIPE_WEBHOOK_SECRET: SECRET }) }));
vi.mock('lib/db', () => ({ db: () => ({}) }));
vi.mock('../../../../server/billing/stripe', () => ({ getStripe: () => stripe }));
vi.mock('../../../../server/billing/webhook', () => ({ handleStripeEvent: handler }));

const { POST } = await import('./route');

const payload = JSON.stringify({
  id: 'evt_fixture_1',
  object: 'event',
  type: 'customer.subscription.updated',
  data: { object: { id: 'sub_1' } },
});

const post = (body: string, signature?: string) =>
  POST(
    new Request('http://localhost/api/webhooks/stripe', {
      method: 'POST',
      body,
      headers: signature ? { 'stripe-signature': signature } : {},
    }),
  );

describe('POST /api/webhooks/stripe', () => {
  beforeEach(() => handler.mockClear());

  it('valid signature → event parsed and handled', async () => {
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    const res = await post(payload, sig);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, outcome: 'processed' });
    expect(handler).toHaveBeenCalledOnce();
    expect((handler.mock.calls[0] as unknown[])[2]).toMatchObject({ id: 'evt_fixture_1' });
  });

  it('missing signature → 400, not handled', async () => {
    expect((await post(payload)).status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('wrong secret → 400', async () => {
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_other' });
    expect((await post(payload, sig)).status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('tampered body → 400', async () => {
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect((await post(payload.replace('sub_1', 'sub_2'), sig)).status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('stale timestamp (outside tolerance) → 400', async () => {
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET, timestamp: Math.floor(Date.now() / 1000) - 3600 });
    expect((await post(payload, sig)).status).toBe(400);
  });
});
