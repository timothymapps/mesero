// Stripe Connect webhook (T802, docs/payments.md §7). The raw body is verified by the route before anything here
// runs. Dedupe: the event id is recorded in the same transaction as its effect, so a repeat delivery is a no-op and
// a failed effect leaves no record (Stripe retries it).
import { paymentsTx } from '../../lib/tx';
import type { PrismaClient } from '../../generated/prisma/client';
import { isUniqueViolation, PaymentsError } from '../../server/errors';
import { applyAccountUpdated, type StripeAccounts, type StripeAccountSnapshot } from './accounts';

export interface ConnectEvent {
  id: string;
  type: string;
  data: { object: unknown };
}

export type ConnectEventOutcome = 'applied' | 'duplicate' | 'ignored' | 'recorded';

export async function applyConnectEvent(
  deps: { prisma: PrismaClient; stripe: StripeAccounts },
  event: ConnectEvent,
): Promise<ConnectEventOutcome> {
  const seen = await deps.prisma.stripeEvent.findUnique({ where: { id: event.id } });
  if (seen) return 'duplicate';

  // Re-read the account from Stripe BEFORE opening the transaction: a slow Stripe call (timeout and retries) must
  // not hold a database transaction open. The fresh snapshot is then applied inside it.
  const accountId = event.type === 'account.updated' ? (event.data.object as { id?: unknown } | null)?.id : undefined;
  let fresh: StripeAccountSnapshot | undefined;
  if (typeof accountId === 'string' && (await deps.prisma.connectedAccount.findUnique({ where: { stripeAccountId: accountId } }))) {
    fresh = await deps.stripe.accounts.retrieve(accountId).catch(() => {
      throw new PaymentsError('UNAVAILABLE'); // nothing recorded: Stripe redelivers
    });
  }
  const snapshot: StripeAccounts = { ...deps.stripe, accounts: { ...deps.stripe.accounts, retrieve: () => Promise.resolve(fresh!) } };

  try {
    return await paymentsTx<ConnectEventOutcome>(deps.prisma, async (tx) => {
      await tx.stripeEvent.create({ data: { id: event.id, type: event.type, source: 'CONNECT' } });
      if (event.type !== 'account.updated') return 'recorded';
      if (typeof accountId !== 'string' || !fresh) return 'ignored';
      const outcome = await applyAccountUpdated({ prisma: tx, stripe: snapshot }, accountId);
      return outcome === 'updated' ? 'applied' : 'ignored';
    });
  } catch (e) {
    // A concurrent delivery of the same event recorded it first: the whole transaction rolled back.
    if (isUniqueViolation(e)) return 'duplicate';
    throw e;
  }
}
