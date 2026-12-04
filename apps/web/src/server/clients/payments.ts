// Typed Payments client (M8). docs/plan/api.md "Payments". Endpoints are added card by card.
// Worker calls use workerContext(userId): the token subject is the only user a call can act for.
import { AccountStatusDto, OnboardingDto } from '@mesero/contracts';
import { callService, type CallContext, type ServiceConfig } from './http';

export function paymentsClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'payments' };
  return {
    /** Worker: creates (or fetches) the Stripe Express account and returns a fresh onboarding link (T802). */
    startOnboarding: (ctx: CallContext) => callService(c, ctx, { method: 'POST', path: '/accounts', schema: OnboardingDto }),
    /** Worker: payout account status. 404 NOT_FOUND until onboarding was started. */
    myAccount: (ctx: CallContext) => callService(c, ctx, { method: 'GET', path: '/accounts/me', schema: AccountStatusDto }),
  };
}

export type PaymentsClient = ReturnType<typeof paymentsClient>;
