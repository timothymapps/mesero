import 'server-only';
import Stripe from 'stripe';
import { env } from '../../lib/env';

let client: Stripe | undefined;

/** Lazy Stripe client. @mesero/env refuses live keys unless STRIPE_LIVE_MODE_ALLOWED=true. */
export function getStripe(): Stripe {
  if (!client) {
    const key = env().STRIPE_SECRET_KEY;
    if (!key) throw new Error('STRIPE_SECRET_KEY is not configured');
    client = new Stripe(key, { appInfo: { name: 'mesero-web' }, maxNetworkRetries: 2 });
  }
  return client;
}
