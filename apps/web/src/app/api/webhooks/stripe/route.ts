// POST /api/webhooks/stripe — subscription events (T209). Raw body + signature verification; fails closed.
import { db } from 'lib/db';
import { env } from 'lib/env';
import { getStripe } from '../../../../server/billing/stripe';
import { handleStripeEvent } from '../../../../server/billing/webhook';

export const dynamic = 'force-dynamic';

const problem = (status: number, title: string) =>
  Response.json({ type: 'about:blank', title, status }, { status, headers: { 'content-type': 'application/problem+json' } });

export async function POST(req: Request): Promise<Response> {
  const cfg = env();
  const secret = cfg.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers.get('stripe-signature');
  if (!secret || !signature) return problem(400, 'Missing signature');

  const body = await req.text();
  const stripe = getStripe();
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, secret);
  } catch {
    return problem(400, 'Invalid signature');
  }

  const outcome = await handleStripeEvent(db(), stripe, event, cfg);
  return Response.json({ received: true, outcome });
}
