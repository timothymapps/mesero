// Worker payout accounts (T802): a Stripe Express connected account per worker, onboarded through a Stripe-hosted
// link. Stripe collects the worker's identity and bank details during onboarding; we send it nothing personal and
// store only the Stripe account id and three status flags. The Stripe calls are injected (StripeAccounts) so tests
// use a fake; lib/deps.ts wires the real client.
import { PaymentsError, isUniqueViolation } from '../../server/errors';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { createLogger } from '@mesero/observability';
import { stripeIdempotencyKey } from '../../lib/stripe';

const log = createLogger({ service: 'payments' });

/** The subset of Stripe's account API this module uses. */
export interface StripeAccountSnapshot {
  id: string;
  details_submitted: boolean;
  charges_enabled: boolean;
  payouts_enabled: boolean;
}

export interface StripeAccounts {
  accounts: {
    create(params: Record<string, unknown>, opts: { idempotencyKey: string }): Promise<StripeAccountSnapshot>;
    retrieve(id: string): Promise<StripeAccountSnapshot>;
  };
  accountLinks: {
    create(params: Record<string, unknown>): Promise<{ url: string }>;
  };
}

/** Database access used here: the real client, or a transaction client from paymentsTx. */
export type AccountsDb = Pick<PrismaClient, 'connectedAccount'> | Prisma.TransactionClient;

export interface AccountsDeps {
  prisma: PrismaClient;
  stripe: StripeAccounts;
  /** Core's public origin (CORE_URL). Without it onboarding cannot return the worker to the app. */
  coreUrl: string | undefined;
}

export interface AccountStatus {
  detailsSubmitted: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

/**
 * Any Stripe failure becomes UNAVAILABLE. The Stripe message is never kept or returned; its type, code and request
 * id are logged (no message, no params) so the cause can be looked up in the Stripe dashboard.
 */
async function viaStripe<T>(op: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    const err = e as { type?: unknown; code?: unknown; requestId?: unknown; statusCode?: unknown };
    log.warn({ op, stripeType: err.type, stripeCode: err.code, stripeRequestId: err.requestId, status: err.statusCode }, 'stripe call failed');
    throw new PaymentsError('UNAVAILABLE');
  }
}

function flags(a: StripeAccountSnapshot): AccountStatus {
  return { detailsSubmitted: a.details_submitted, chargesEnabled: a.charges_enabled, payoutsEnabled: a.payouts_enabled };
}

/**
 * The worker's onboarding link. Creates the Express account once per worker (idempotency key on our user id, and
 * a unique row), then returns a fresh account link on every call.
 */
export async function startOnboarding(deps: AccountsDeps, userId: string): Promise<{ onboardingUrl: string }> {
  if (!deps.coreUrl) throw new PaymentsError('UNAVAILABLE');
  const { prisma, stripe } = deps;

  let row = await prisma.connectedAccount.findUnique({ where: { userId } });
  if (!row) {
    // Express-equivalent account described with controller properties (the legacy `type: 'express'` is refused
    // when the platform is not the losses collector). Stripe hosts onboarding and the Express dashboard, Stripe
    // collects requirements and is liable for unrecoverable negative balances on the worker's account; the platform
    // pays Stripe fees. US platforms need Stripe's approval for transfers-only accounts, so card_payments is
    // requested with transfers. Idempotency key v1: the parameters changed from the original `type` request.
    const account = await viaStripe('accounts.create', () =>
      stripe.accounts.create(
        {
          country: 'US',
          business_type: 'individual',
          controller: {
            stripe_dashboard: { type: 'express' },
            fees: { payer: 'application' },
            losses: { payments: 'stripe' },
            requirement_collection: 'stripe',
          },
          capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
          metadata: { userId },
        },
        { idempotencyKey: stripeIdempotencyKey('account', userId, 1) },
      ),
    );
    try {
      row = await prisma.connectedAccount.create({
        data: { userId, stripeAccountId: account.id, ...flags(account) },
      });
    } catch (e) {
      // A concurrent request for the same worker won the insert: keep its row (one account per worker).
      if (!isUniqueViolation(e)) throw e;
      row = await prisma.connectedAccount.findUnique({ where: { userId } });
      if (!row) throw new PaymentsError('UNAVAILABLE');
    }
  }

  const link = await viaStripe('accountLinks.create', () =>
    stripe.accountLinks.create({
      account: row.stripeAccountId,
      type: 'account_onboarding',
      refresh_url: `${deps.coreUrl}/me/payouts?refresh=1`,
      return_url: `${deps.coreUrl}/me/payouts?done=1`,
    }),
  );
  return { onboardingUrl: link.url };
}

/** The worker's status flags. 404 NOT_FOUND until onboarding was started. */
export async function accountStatus(prisma: PrismaClient, userId: string): Promise<AccountStatus> {
  const row = await prisma.connectedAccount.findUnique({ where: { userId } });
  if (!row) throw new PaymentsError('NOT_FOUND');
  return { detailsSubmitted: row.detailsSubmitted, chargesEnabled: row.chargesEnabled, payoutsEnabled: row.payoutsEnabled };
}

export type AccountUpdateOutcome = 'updated' | 'ignored';

/**
 * Brings the flags of one account up to date. The event snapshot is never trusted (events can arrive out of
 * order): the account is read again from Stripe. An account we do not know is ignored.
 */
export async function applyAccountUpdated(
  deps: { prisma: AccountsDb; stripe: StripeAccounts },
  stripeAccountId: string,
): Promise<AccountUpdateOutcome> {
  const row = await deps.prisma.connectedAccount.findUnique({ where: { stripeAccountId } });
  if (!row) return 'ignored';

  const fresh = await viaStripe('accounts.retrieve', () => deps.stripe.accounts.retrieve(stripeAccountId));
  if (fresh.id !== stripeAccountId) return 'ignored';

  await deps.prisma.connectedAccount.update({ where: { userId: row.userId }, data: flags(fresh) });
  return 'updated';
}
