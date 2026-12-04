// Wiring for the Stripe-backed domain (T802). Built lazily per request so importing this module never needs env
// (e.g. during `next build`). Every call fails closed: no key or live key → StripeConfigError → 500.
import type Stripe from 'stripe';
import type { StripeAccountSnapshot, StripeAccounts, AccountsDeps } from '../domain/accounts/accounts';
import { db } from './db';
import { env } from './env';
import { stripeClient } from './stripe';

export interface PaymentsDeps extends AccountsDeps {
  /** The real `stripe.webhooks` (signature verification of raw bodies). */
  webhooks: Stripe['webhooks'];
  connectWebhookSecret: string | undefined;
}

function accountsAdapter(stripe: Stripe): StripeAccounts {
  return {
    accounts: {
      create: (params, opts) => stripe.accounts.create(params as unknown as Stripe.AccountCreateParams, opts) as Promise<StripeAccountSnapshot>,
      retrieve: (id) => stripe.accounts.retrieve(id) as Promise<StripeAccountSnapshot>,
    },
    accountLinks: {
      create: (params) => stripe.accountLinks.create(params as unknown as Stripe.AccountLinkCreateParams),
    },
  };
}

export function paymentsDeps(): PaymentsDeps {
  const cfg = env();
  const stripe = stripeClient(cfg);
  return {
    prisma: db(),
    stripe: accountsAdapter(stripe),
    coreUrl: cfg.CORE_URL,
    webhooks: stripe.webhooks,
    connectWebhookSecret: cfg.STRIPE_CONNECT_WEBHOOK_SECRET,
  };
}
