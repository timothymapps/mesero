// Stripe platform webhook (T803): payment_intent.*, charge.refunded, transfer.created. Not a service-token route:
// Stripe signs the raw body with STRIPE_WEBHOOK_SECRET. A bad or missing signature is 400 and changes nothing; a
// missing secret is a generic 500. Responses never carry Stripe's or our internal messages.
import { applyPlatformEvent, type PlatformEvent } from '../../../../domain/webhooks/platform';
import { paymentFlowDeps } from '../../../../lib/deps';
import { env } from '../../../../lib/env';
import { toProblem } from '../../../../lib/http';
import { stripeClient } from '../../../../lib/stripe';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  try {
    const cfg = env();
    if (!cfg.STRIPE_WEBHOOK_SECRET) return Response.json({ error: 'INTERNAL' }, { status: 500 });
    const stripe = stripeClient(cfg); // no key / live key → StripeConfigError → 500, never a signature error
    const raw = await req.text();
    let event: PlatformEvent;
    try {
      event = stripe.webhooks.constructEvent(raw, req.headers.get('stripe-signature') ?? '', cfg.STRIPE_WEBHOOK_SECRET) as unknown as PlatformEvent;
    } catch {
      return Response.json({ error: 'INVALID_SIGNATURE' }, { status: 400 });
    }
    await applyPlatformEvent(paymentFlowDeps(), event);
    return Response.json({ received: true }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return toProblem(e);
  }
}
