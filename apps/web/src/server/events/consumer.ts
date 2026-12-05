// Core's inbound events (T609). marketplace.match.confirmed → ContactGrant(BOOKING) for the restaurant and the
// booked worker, expiring CONTACT_GRANT_AFTER_SHIFT_DAYS after the shift ends; core.contact_grant.created through
// the outbox. Runs inside consumeOnce, so a redelivery is a no-op. Grants exist ONLY for confirmed matches: no
// other marketplace event creates one.
// marketplace.profile.updated → upsert core.worker_profile_ref (T1208), so the sidebar knows who has a worker
// profile. consumeOnce skips duplicates and versions not newer than the last one applied for that profile.
// Every other event type is acknowledged and ignored.
import { consumeOnce, type ConsumeResult } from '@mesero/events';
import type { EventEnvelope } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { coreEventsDb, outboxFor, type CoreTx } from './outbox';

const DAY_MS = 86_400_000;

interface MatchConfirmed {
  matchId: string;
  restaurantId: string;
  workerUserId: string;
  endAt?: string;
}

async function grantBooking(prisma: PrismaClient, tx: CoreTx, d: MatchConfirmed, afterShiftDays: number, now: Date): Promise<void> {
  // Without the shift end there is no expiry to set; an open-ended grant is not acceptable.
  if (!d.endAt) return;
  const existing = await tx.contactGrant.findFirst({ where: { reason: 'BOOKING', sourceId: d.matchId } });
  if (existing) return;
  // A restaurant deleted since the booking has no one to reveal the phone to.
  if (!(await tx.restaurant.findUnique({ where: { id: d.restaurantId }, select: { id: true } }))) return;
  const grant = await tx.contactGrant.create({
    data: {
      restaurantId: d.restaurantId,
      workerUserId: d.workerUserId,
      reason: 'BOOKING',
      sourceId: d.matchId,
      createdAt: now,
      expiresAt: new Date(new Date(d.endAt).getTime() + afterShiftDays * DAY_MS),
      // T1500: the location window (revealLocation) ends 24 h after this.
      shiftEndAt: new Date(d.endAt),
    },
  });
  await outboxFor(prisma, tx)({
    type: 'core.contact_grant.created',
    tenantId: d.restaurantId,
    aggregateId: grant.id,
    aggregateVersion: 1,
    data: { grantId: grant.id, restaurantId: d.restaurantId, workerUserId: d.workerUserId, reason: 'BOOKING' },
  });
}

interface ProfileUpdated {
  userId: string;
  hasProfile: true;
  discoverable?: boolean;
}

async function recordWorkerProfile(tx: CoreTx, userId: string, at: Date): Promise<void> {
  await tx.workerProfileRef.upsert({ where: { userId }, create: { userId, updatedAt: at }, update: { updatedAt: at } });
}

export async function handleCoreEvent(
  prisma: PrismaClient,
  event: EventEnvelope,
  opts: { grantAfterShiftDays: number; now?: () => Date },
): Promise<ConsumeResult | 'ignored'> {
  if (event.type === 'marketplace.match.confirmed') {
    const d = event.data as MatchConfirmed;
    // The envelope tenant and the payload must agree; anything else is not a booking we can trust.
    if (event.tenantId && event.tenantId !== d.restaurantId) return 'ignored';
    return consumeOnce(coreEventsDb(prisma), event, (tx) => grantBooking(prisma, tx, d, opts.grantAfterShiftDays, (opts.now ?? (() => new Date()))()));
  }
  if (event.type === 'marketplace.profile.updated') {
    const d = event.data as ProfileUpdated;
    // The aggregate is the profile, keyed by its user; anything else is not an event we can trust.
    if (event.aggregateId !== d.userId || d.hasProfile !== true) return 'ignored';
    return consumeOnce(coreEventsDb(prisma), event, (tx) => recordWorkerProfile(tx, d.userId, new Date(event.occurredAt)));
  }
  return 'ignored';
}
