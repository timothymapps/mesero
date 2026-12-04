// Inbound events (T803). marketplace.match.completed → a PENDING Payment (P1), through consumeOnce: a redelivered
// event id is 'duplicate'; createFromMatch is also an upsert on match_id, so even a new event id for the same match
// cannot create a second payment. Pago automático (T1105): after that transaction has committed, an auto-paid
// payment is charged through autoPayCompleted (the only Stripe call on this path).
import { consumeOnce, type ConsumeResult } from '@mesero/events';
import { EVENT_PAYLOADS, type EventEnvelope } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { paymentsEventsDb } from '../../lib/events';
import { autoPayCompleted } from '../../domain/payments/auto-pay';
import { createFromMatch, type PaymentDeps } from '../../domain/payments/payments';

export interface ConsumerDeps {
  prisma: PrismaClient;
  autoConfirmHours: number;
  now: () => Date;
  /** The Stripe-backed flow. Built only for an auto-paid match, so plain event consumption needs no Stripe key. */
  flow: () => PaymentDeps;
}

export async function handleEvent(deps: ConsumerDeps, event: EventEnvelope): Promise<ConsumeResult | 'ignored'> {
  if (event.type !== 'marketplace.match.completed') return 'ignored';
  const m = EVENT_PAYLOADS['marketplace.match.completed'].parse(event.data);
  const result = await consumeOnce(paymentsEventsDb(deps.prisma), event, (tx) =>
    createFromMatch(tx, deps, {
      matchId: m.matchId,
      restaurantId: m.restaurantId,
      workerUserId: m.workerUserId,
      hourlyRateCents: m.hourlyRateCents,
      scheduledMinutes: m.scheduledMinutes,
      confirmedMinutes: m.confirmedMinutes,
      ...(m.reason ? { reason: m.reason } : {}),
      ...(m.restaurantName ? { restaurantName: m.restaurantName } : {}),
      ...(m.endAt ? { endAt: m.endAt } : {}),
    }),
  );
  // Stripe is called only here, after the transaction above committed. 'duplicate' is included on purpose: if the
  // auto-pay call threw last time, QStash redelivers and this retries it. 'stale' changes nothing.
  if (result === 'processed' || result === 'duplicate') {
    await autoPayCompleted({ prisma: deps.prisma, flow: deps.flow }, m.matchId);
  }
  return result;
}
