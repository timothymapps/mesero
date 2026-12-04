// Typed Payments client (M8). docs/plan/api.md "Payments". Endpoints are added card by card.
// Worker calls use workerContext(userId): the token subject is the only user a call can act for.
import {
  AccountStatusDto,
  ChargesDto,
  EarningsDto,
  OnboardingDto,
  PaymentDto,
  PaymentMethodDto,
  QuoteDto,
  SetupIntentDto,
} from '@mesero/contracts';
import { z } from 'zod';
import { callService, type CallContext, type ServiceConfig } from './http';

export function paymentsClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'payments' };
  return {
    /** Worker: creates (or fetches) the Stripe Express account and returns a fresh onboarding link (T802). */
    startOnboarding: (ctx: CallContext) => callService(c, ctx, { method: 'POST', path: '/accounts', schema: OnboardingDto }),
    /** Worker: payout account status. 404 NOT_FOUND until onboarding was started. */
    myAccount: (ctx: CallContext) => callService(c, ctx, { method: 'GET', path: '/accounts/me', schema: AccountStatusDto }),

    // Restaurant side: restaurantContext(membership) — owners/managers only carry payments:write.
    /** New SetupIntent → { clientSecret } for Stripe Elements (the card goes browser → Stripe, never through us). */
    setupPaymentMethod: (ctx: CallContext) => callService(c, ctx, { method: 'POST', path: '/payment-methods/setup', schema: SetupIntentDto }),
    /** After Elements confirmed the setup: Payments re-reads it from Stripe and saves the card if it is this restaurant's. */
    confirmPaymentMethod: (ctx: CallContext, setupIntentId: string) =>
      callService(c, ctx, { method: 'POST', path: '/payment-methods/confirm', json: { setupIntentId }, schema: z.object({ saved: z.boolean() }) }),
    /** { brand, last4 } of the default card, or null. */
    paymentMethod: (ctx: CallContext) => callService(c, ctx, { method: 'GET', path: '/payment-methods', schema: PaymentMethodDto }),
    charges: (ctx: CallContext, restaurantId: string) =>
      callService(c, ctx, { method: 'GET', path: '/charges', query: { restaurantId }, schema: ChargesDto }),
    /** Confirm worked hours. Omit confirmedMinutes to accept the proposed hours; a different value needs a reason. */
    confirmPayment: (ctx: CallContext, matchId: string, body: { confirmedMinutes?: number; adjustmentReason?: string }) =>
      callService(c, ctx, { method: 'POST', path: `/payments/${encodeURIComponent(matchId)}/confirm`, json: body, schema: PaymentDto }),
    quote: (ctx: CallContext, hourlyRateCents: number, minutes: number) =>
      callService(c, ctx, { method: 'GET', path: '/pricing/quote', query: { hourlyRateCents: String(hourlyRateCents), minutes: String(minutes) }, schema: QuoteDto }),

    // Worker side: workerContext(userId).
    earnings: (ctx: CallContext, range: { from?: string; to?: string } = {}) =>
      callService(c, ctx, { method: 'GET', path: '/earnings', query: { from: range.from, to: range.to }, schema: EarningsDto }),
  };
}

export type PaymentsClient = ReturnType<typeof paymentsClient>;
