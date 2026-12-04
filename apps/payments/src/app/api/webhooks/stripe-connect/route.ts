// Stripe Connect webhook (account.updated and the other Connect events, T802). Not a service-token route: Stripe
// signs the raw body with STRIPE_CONNECT_WEBHOOK_SECRET. A bad or missing signature is 400 and writes nothing;
// a missing secret is a generic 500. Failures return problem responses without Stripe's or our internal messages.
import { applyConnectEvent, type ConnectEvent } from '../../../../domain/accounts/connect-webhook';
import { paymentsDeps } from '../../../../lib/deps';
import { toProblem } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  try {
    const deps = paymentsDeps();
    if (!deps.connectWebhookSecret) return Response.json({ error: 'INTERNAL' }, { status: 500 });

    const raw = await req.text();
    let event: ConnectEvent;
    try {
      event = deps.webhooks.constructEvent(raw, req.headers.get('stripe-signature') ?? '', deps.connectWebhookSecret) as unknown as ConnectEvent;
    } catch {
      return Response.json({ error: 'INVALID_SIGNATURE' }, { status: 400 });
    }

    await applyConnectEvent(deps, event);
    return Response.json({ received: true }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return toProblem(e);
  }
}
