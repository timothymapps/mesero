// Inbound core.membership.* events → the StaffRef mirror (T304). Each delivery runs through consumeOnce:
// a redelivered event id is 'duplicate', and an event older than one already applied for the same membership
// (aggregateId = membershipId, aggregateVersion = membership version) is 'stale' and changes nothing.
import { consumeOnce, type ConsumeResult } from '@mesero/events';
import { EVENT_PAYLOADS, type EventEnvelope } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { workforceEventsDb } from '../../lib/events';

/** Event types that change a person's membership in a restaurant. */
const MEMBERSHIP_TYPES = new Set(['core.membership.activated', 'core.membership.ended']);

/**
 * Applies one event. Returns 'processed' | 'duplicate' | 'stale' for membership events and 'ignored' for any
 * other type, and for OWNER memberships. The payload is validated against the contract here, so callers may pass an unvalidated envelope.
 */
export async function handleEvent(prisma: PrismaClient, event: EventEnvelope): Promise<string> {
  if (!MEMBERSHIP_TYPES.has(event.type)) return 'ignored';
  const type = event.type as 'core.membership.activated' | 'core.membership.ended';
  const m = EVENT_PAYLOADS[type].parse(event.data);
  // Owners are not part of the roster (T1106: announced so Notifications can find them).
  if (m.role === 'OWNER') return 'ignored';
  const status = type === 'core.membership.activated' ? 'ACTIVE' : 'ENDED';
  const result: ConsumeResult = await consumeOnce(workforceEventsDb(prisma), event, async (tx) => {
    await tx.staffRef.upsert({
      where: { membershipId: m.membershipId },
      create: {
        membershipId: m.membershipId,
        userId: m.userId,
        restaurantId: m.restaurantId,
        displayName: m.displayName,
        engagement: m.engagement,
        status,
      },
      update: {
        userId: m.userId,
        restaurantId: m.restaurantId,
        displayName: m.displayName,
        engagement: m.engagement,
        status,
      },
    });
  });
  return result;
}
