// Stripe Connect webhook (T802, docs/payments.md §7). The raw body is verified by the route before anything here
// runs. Dedupe: the event id is recorded in the same transaction as its effect, so a repeat delivery is a no-op and
// a failed effect leaves no record (Stripe retries it).
import { paymentsTx } from '../../lib/tx';
import type { PrismaClient } from '../../generated/prisma/client';
import { isUniqueViolation } from '../../server/errors';
import { applyAccountUpdated, type StripeAccounts } from './accounts';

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

  try {
    return await paymentsTx<ConnectEventOutcome>(deps.prisma, async (tx) => {
      await tx.stripeEvent.create({ data: { id: event.id, type: event.type, source: 'CONNECT' } });
      if (event.type !== 'account.updated') return 'recorded';

      const accountId = (event.data.object as { id?: unknown } | null)?.id;
      if (typeof accountId !== 'string') return 'ignored';
      const outcome = await applyAccountUpdated({ prisma: tx, stripe: deps.stripe }, accountId);
      return outcome === 'updated' ? 'applied' : 'ignored';
    });
  } catch (e) {
    // A concurrent delivery of the same event recorded it first: the whole transaction rolled back.
    if (isUniqueViolation(e)) return 'duplicate';
    throw e;
  }
}
