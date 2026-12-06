// Outbox writes for time-off and swap requests (T1604). Each call runs inside the caller's transaction, so the event
// exists if and only if the request change commits (CLAUDE.md "Events"). Payloads are defined in @mesero/contracts.
import { enqueue, prismaTx } from '@mesero/events';
import type { EventPayload } from '@mesero/contracts';
import type { Prisma } from '../../generated/prisma/client';

type Tx = Prisma.TransactionClient;

export type TimeOffEventType =
  | 'workforce.time_off.requested'
  | 'workforce.time_off.approved'
  | 'workforce.time_off.rejected'
  | 'workforce.time_off.cancelled';

export type SwapEventType =
  | 'workforce.swap.requested'
  | 'workforce.swap.approved'
  | 'workforce.swap.rejected'
  | 'workforce.swap.cancelled';

export interface RequestEvent<T extends TimeOffEventType | SwapEventType> {
  type: T;
  aggregateId: string;
  /** 1 when requested, 2 once decided or cancelled: a request only ever moves PENDING → one final state. */
  aggregateVersion: number;
  tenantId: string;
  data: EventPayload<T>;
}

/** Writes one request event into `tx`. */
export function emitRequestEvent<T extends TimeOffEventType | SwapEventType>(tx: Tx, event: RequestEvent<T>) {
  return enqueue(prismaTx(tx), event);
}
