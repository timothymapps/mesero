// Worker payout accounts (T802): a Stripe Express connected account per worker, onboarded through a Stripe-hosted
// link. Stripe collects the worker's identity and bank details during onboarding; we send it nothing personal and
// store only the Stripe account id and three status flags. The Stripe calls are injected (StripeAccounts) so tests
// use a fake; lib/deps.ts wires the real client.
import { PaymentsError, isUniqueViolation } from '../../server/errors';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { stripeIdempotencyKey } from '../../lib/stripe';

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

/** Any Stripe failure becomes UNAVAILABLE. The Stripe message is never kept or returned. */
async function viaStripe<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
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
    const account = await viaStripe(() =>
      stripe.accounts.create(
        {
          type: 'express',
          country: 'US',
          business_type: 'individual',
          capabilities: { transfers: { requested: true } },
          metadata: { userId },
        },
        { idempotencyKey: stripeIdempotencyKey('account', userId) },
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

  const link = await viaStripe(() =>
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

  const fresh = await viaStripe(() => deps.stripe.accounts.retrieve(stripeAccountId));
  if (fresh.id !== stripeAccountId) return 'ignored';

  await deps.prisma.connectedAccount.update({ where: { userId: row.userId }, data: flags(fresh) });
  return 'updated';
}
