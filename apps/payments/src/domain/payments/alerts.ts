// Alerts for a person (T805): an outbox event with ids only, plus a log line without personal data.
import { enqueue, prismaTx } from '@mesero/events';
import type { Payment } from '../../generated/prisma/client';
import type { PaymentsTx } from '../../lib/tx';

export type AlertKind = 'LEDGER_MISMATCH' | 'AMOUNT_MISMATCH' | 'DISPUTE_OPENED' | 'CHARGEBACK' | 'TRANSFER_REJECTED';

export async function raiseAlert(tx: PaymentsTx, kind: AlertKind, p: Pick<Payment, 'id' | 'matchId' | 'restaurantId' | 'version'>): Promise<void> {
  console.error('[payments] alert', { kind, paymentId: p.id });
  await enqueue(prismaTx(tx), {
    type: 'payments.alert.raised',
    aggregateId: p.id,
    aggregateVersion: p.version,
    tenantId: p.restaurantId,
    data: { kind, paymentId: p.id, matchId: p.matchId },
  });
}

