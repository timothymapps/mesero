// Inbound events (T803). marketplace.match.completed → a PENDING Payment (P1), through consumeOnce: a redelivered
// event id is 'duplicate'; createFromMatch is also an upsert on match_id, so even a new event id for the same match
// cannot create a second payment.
import { consumeOnce, type ConsumeResult } from '@mesero/events';
import { EVENT_PAYLOADS, type EventEnvelope } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { paymentsEventsDb } from '../../lib/events';
import { createFromMatch } from '../../domain/payments/payments';

export interface ConsumerDeps {
  prisma: PrismaClient;
  autoConfirmHours: number;
  now: () => Date;
}

export async function handleEvent(deps: ConsumerDeps, event: EventEnvelope): Promise<ConsumeResult | 'ignored'> {
  if (event.type !== 'marketplace.match.completed') return 'ignored';
  const m = EVENT_PAYLOADS['marketplace.match.completed'].parse(event.data);
  return consumeOnce(paymentsEventsDb(deps.prisma), event, (tx) =>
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
}
