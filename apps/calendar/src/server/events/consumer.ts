// Inbound events (T405). Every delivery runs through consumeOnce: a redelivered event id is 'duplicate', and
// an event not newer than one already applied for the same aggregate is 'stale' and changes nothing.
//
// workforce.shift.* keeps the person's SHIFT block in sync with Workforce (the source of truth for who works
// when). Normally the block already exists because Workforce's assign saga committed it synchronously; the
// event is the reconciliation path. Under the per-person lock that every occupancy writer takes:
//   - no person (unassigned) or cancelled → delete the shift's SHIFT blocks;
//   - a SHIFT block for this shift with the same person and time → nothing to do;
//   - otherwise delete the shift's stale SHIFT blocks, then adopt this restaurant's live reservation for the
//     same person and exact time if one exists (the saga's commit has not arrived yet; it becomes a no-op),
//     else insert the block — unless it would overlap another shift or live reservation of the person, in
//     which case nothing is inserted and calendar.occupancy.conflict is emitted.
// core.restaurant.updated → restaurant_ref (the name shown in the worker's feed).
import { consumeOnce, enqueue, prismaTx } from '@mesero/events';
import { EVENT_PAYLOADS, type EventEnvelope, type ShiftStatus } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { calendarEventsDb } from '../../lib/events';
import type { CalendarTx } from '../../lib/tx';
import { lockPerson } from '../occupancy/service';

const SHIFT_TYPES = new Set([
  'workforce.shift.published',
  'workforce.shift.assigned',
  'workforce.shift.changed',
  'workforce.shift.cancelled',
]);

type ShiftType = 'workforce.shift.published' | 'workforce.shift.assigned' | 'workforce.shift.changed' | 'workforce.shift.cancelled';

/** Applies one event: 'processed' | 'duplicate' | 'stale', or 'ignored' for types Calendar does not consume. */
export async function handleEvent(prisma: PrismaClient, event: EventEnvelope, now: () => Date = () => new Date()): Promise<string> {
  if (event.type === 'core.restaurant.updated') {
    const r = EVENT_PAYLOADS['core.restaurant.updated'].parse(event.data);
    return consumeOnce(calendarEventsDb(prisma), event, async (tx) => {
      await tx.restaurantRef.upsert({
        where: { restaurantId: r.restaurantId },
        create: { restaurantId: r.restaurantId, name: r.name, version: r.version },
        update: { name: r.name, version: r.version },
      });
    });
  }
  if (!SHIFT_TYPES.has(event.type)) return 'ignored';
  const type = event.type as ShiftType;
  const s = EVENT_PAYLOADS[type].parse(event.data);
  return consumeOnce(calendarEventsDb(prisma), event, async (tx) => {
    const desired =
      type === 'workforce.shift.cancelled' || !s.userId
        ? null
        : { userId: s.userId, startAt: new Date(s.startAt), endAt: new Date(s.endAt) };
    await syncShift(tx, event, { shiftId: s.shiftId, restaurantId: s.restaurantId, status: s.status, desired }, now());
  });
}

interface ShiftState {
  shiftId: string;
  restaurantId: string;
  /** From the triggering event (T1504 onward). Calendar stores no shift status of its own. */
  status?: ShiftStatus;
  desired: { userId: string; startAt: Date; endAt: Date } | null;
}

async function syncShift(tx: CalendarTx, event: EventEnvelope, st: ShiftState, now: Date): Promise<void> {
  if (st.desired) await lockPerson(tx, st.desired.userId);
  const current = await tx.occupancyBlock.findMany({ where: { kind: 'SHIFT', sourceId: st.shiftId } });

  const d = st.desired;
  const matches = (b: { userId: string; startAt: Date; endAt: Date }) =>
    !!d && b.userId === d.userId && b.startAt.getTime() === d.startAt.getTime() && b.endAt.getTime() === d.endAt.getTime();

  const stale = current.filter((b) => !matches(b));
  if (stale.length) await tx.occupancyBlock.deleteMany({ where: { id: { in: stale.map((b) => b.id) } } });
  if (!d || current.some(matches)) return;

  // Expired reservations never block (same rule as reserve).
  await tx.occupancyBlock.deleteMany({ where: { userId: d.userId, kind: 'RESERVED', reservationExpiresAt: { lte: now } } });

  const pending = await tx.occupancyBlock.findFirst({
    where: {
      userId: d.userId,
      restaurantId: st.restaurantId,
      kind: 'RESERVED',
      startAt: d.startAt,
      endAt: d.endAt,
      OR: [{ sourceId: null }, { sourceId: st.shiftId }],
    },
  });
  if (pending) {
    if (pending.replacesBlockId) {
      await tx.occupancyBlock.deleteMany({ where: { id: pending.replacesBlockId, userId: d.userId } });
    }
    await tx.occupancyBlock.update({
      where: { id: pending.id },
      data: { kind: 'SHIFT', sourceId: st.shiftId, reservationExpiresAt: null, replacesBlockId: null },
    });
    return;
  }

  // Under the lock this check is race-free; it mirrors the exclusion constraint (same shift may overlap).
  const clash = await tx.occupancyBlock.findFirst({
    where: {
      userId: d.userId,
      kind: { in: ['SHIFT', 'RESERVED'] },
      startAt: { lt: d.endAt },
      endAt: { gt: d.startAt },
      // Explicit null branch: NOT { sourceId } alone would drop rows whose source_id is NULL.
      OR: [{ sourceId: null }, { sourceId: { not: st.shiftId } }],
    },
    select: { id: true },
  });
  if (clash) {
    await enqueue(prismaTx(tx), {
      type: 'calendar.occupancy.conflict',
      aggregateId: st.shiftId,
      aggregateVersion: event.aggregateVersion,
      tenantId: st.restaurantId,
      data: {
        userId: d.userId,
        range: { startAt: d.startAt.toISOString(), endAt: d.endAt.toISOString() },
        reservationId: null,
        // T1606: which shift clashed and its status, so Notifications can word a draft clash clearly.
        shiftId: st.shiftId,
        restaurantId: st.restaurantId,
        status: st.status,
      },
    });
    return;
  }

  await tx.occupancyBlock.create({
    data: {
      userId: d.userId,
      startAt: d.startAt,
      endAt: d.endAt,
      kind: 'SHIFT',
      sourceId: st.shiftId,
      restaurantId: st.restaurantId,
    },
  });
}
