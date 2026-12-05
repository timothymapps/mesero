// Wiring for the Stripe-backed domain (T802). Built lazily per request so importing this module never needs env
// (e.g. during `next build`). Every call fails closed: no key or live key → StripeConfigError → 500.
import type Stripe from 'stripe';
import type { StripeAccountSnapshot, StripeAccounts, AccountsDeps } from '../domain/accounts/accounts';
import { StripeGateway } from '../domain/payments/gateway';
import type { PaymentDeps } from '../domain/payments/payments';
import type { ConsumerDeps } from '../server/events/consumer';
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

/**
 * The charge/ledger/payout flow (T803). Stripe is built lazily: without STRIPE_SECRET_KEY (or with a live key and
 * STRIPE_LIVE_MODE_ALLOWED off) this throws StripeConfigError and the route answers 500 without moving money.
 */
export function paymentFlowDeps(): PaymentDeps {
  const cfg = env();
  return {
    prisma: db(),
    stripe: new StripeGateway(stripeClient(cfg)),
    fee: { enabled: cfg.PLATFORM_FEE_ENABLED, bps: cfg.PLATFORM_FEE_BPS, minCents: cfg.PLATFORM_FEE_MIN_CENTS, maxCents: cfg.PLATFORM_FEE_MAX_CENTS },
    adjustMaxMinutes: cfg.PAY_HOURS_ADJUST_MAX_MINUTES,
    autoConfirmHours: cfg.PAY_AUTO_CONFIRM_HOURS,
    transferAlertAttempts: cfg.PAY_TRANSFER_ALERT_ATTEMPTS,
    now: () => new Date(),
  };
}

/** Event consumption needs the database and the auto-confirm delay; Stripe (`flow`) only for an auto-paid match. */
export function consumerDeps(): ConsumerDeps {
  const cfg = env();
  return { prisma: db(), autoConfirmHours: cfg.PAY_AUTO_CONFIRM_HOURS, now: () => new Date(), flow: paymentFlowDeps };
}

/** The payment flow plus the dispute window (T805). */
export function disputeDeps(): PaymentDeps & { disputeWindowHours: number } {
  return { ...paymentFlowDeps(), disputeWindowHours: env().PAY_DISPUTE_WINDOW_HOURS };
}
