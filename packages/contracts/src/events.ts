import { z } from 'zod';
import { imageUrlListOut, MAX_PLACE_PHOTOS } from './image-url';
import { Cents, CuisineTypes, Id, IsoDateTime, RateCents, TimeRange, TipNote, TownCode, Version } from './common';
import { Engagement, GrantReason, OfferKind, PositionCode, RequestStatus, Role, ShiftStatus, TipPolicy } from './enums';

/** Event envelope (MIGRATION_PLAN.md Appendix B). */
export const EventEnvelope = z.object({
  id: z.guid(),
  type: z.string().regex(/^[a-z]+\.[a-z_]+\.[a-z_]+$/),
  schemaVersion: z.number().int().min(1),
  occurredAt: IsoDateTime,
  tenantId: Id.optional(),
  aggregateId: Id,
  aggregateVersion: z.number().int().min(0),
  data: z.unknown(),
});
export type EventEnvelope = z.infer<typeof EventEnvelope>;

const RestaurantUpdated = z.object({
  restaurantId: Id,
  name: z.string(),
  slug: z.string(),
  townCode: TownCode,
  description: z.string().nullable(),
  logoUrl: z.string().url().nullable(),
  /** T1701, additive: absent in events emitted before it (consumers read absent as no photos / no menu). */
  placePhotoUrls: imageUrlListOut(MAX_PLACE_PHOTOS).optional(),
  menuUrl: z.string().url().nullable().optional(),
  tipPolicy: TipPolicy,
  tipNote: TipNote.nullable(),
  /** Optional so events emitted before T1700 still parse; consumers treat a missing field as []. */
  cuisineTypes: CuisineTypes.optional(),
  isListed: z.boolean(),
  version: Version,
});
const Membership = z.object({
  membershipId: Id,
  userId: Id,
  restaurantId: Id,
  engagement: Engagement,
  displayName: z.string(),
  /** Optional so events emitted before T1106 still parse. OWNER memberships are announced so Notifications can find owners. */
  role: Role.optional(),
});
const ContactGrant = z.object({ grantId: Id, restaurantId: Id, workerUserId: Id, reason: GrantReason });
const Shift = z.object({
  shiftId: Id,
  restaurantId: Id,
  staffId: Id.nullable(),
  userId: Id.nullable(),
  startAt: IsoDateTime,
  endAt: IsoDateTime,
  positionId: Id,
  version: Version,
  /**
   * T1504, additive: on an unassign `userId` is already empty, so this is the person who was removed. Absent in
   * events emitted before T1504 (no one is named as removed).
   */
  previousUserId: Id.nullable().optional(),
  /**
   * T1504, additive: the shift's status after the change. A DRAFT reaches no staff until it is published, so
   * Notifications stays silent for it. Absent in events emitted before T1504 (treated as not a draft).
   */
  status: ShiftStatus.optional(),
  /** T1504, additive: on a cancel, the status before it (a cancelled draft was never announced to anyone). */
  previousStatus: ShiftStatus.optional(),
  /**
   * T1607, additive: true on the `.changed` a saga writes when the Calendar commit failed and the shift was put back
   * as it was. `previousUserId` then names the person who briefly held it (and may have been told about it). Absent
   * in every other event and in events emitted before T1607.
   */
  reverted: z.boolean().optional(),
});
/**
 * T1604: a time-off request (one row, one aggregate). `userId` is the requester (null only if their staff row is
 * missing). The reason is deliberately absent: no event carries it. `status` is the status after the change; a
 * request moves PENDING → one final state, so aggregateVersion is 1 on requested and 2 after it.
 */
const TimeOffRequestEvent = z.object({
  timeOffId: Id,
  restaurantId: Id,
  staffId: Id,
  userId: Id.nullable(),
  startAt: IsoDateTime,
  endAt: IsoDateTime,
  status: RequestStatus,
});
/**
 * T1604: a shift swap request. `fromUserId` asked, `toUserId` is the colleague offered the shift. The shift times
 * are included so the people told can name the shift. Same versioning as time off (1 requested, 2 decided).
 */
const SwapRequestEvent = z.object({
  swapId: Id,
  restaurantId: Id,
  shiftId: Id,
  fromStaffId: Id,
  fromUserId: Id.nullable(),
  toStaffId: Id,
  toUserId: Id.nullable(),
  shiftStartAt: IsoDateTime,
  shiftEndAt: IsoDateTime,
  status: RequestStatus,
});
const Occupancy = z.object({ userId: Id, range: TimeRange, reservationId: Id.nullable() });
/**
 * T1606, additive: the shift that clashed. `status` lets Notifications tell a DRAFT (planning; the person hears a
 * "pendiente de publicar" message, the owner a short note) from a published shift. Events emitted before T1606
 * carry none of these and keep the generic message.
 */
const OccupancyConflict = Occupancy.extend({
  shiftId: Id.optional(),
  restaurantId: Id.optional(),
  status: ShiftStatus.optional(),
});
const Posting = z.object({
  postingId: Id,
  restaurantId: Id,
  positionCode: PositionCode,
  townCode: TownCode,
  hourlyRateCents: RateCents,
  tipPolicy: TipPolicy,
  startAt: IsoDateTime,
  endAt: IsoDateTime,
});
const Offer = z.object({
  offerId: Id,
  postingId: Id,
  restaurantId: Id,
  workerUserId: Id,
  hourlyRateCents: RateCents,
  /** OFFER (restaurant → worker) or APPLICATION (worker → posting); Notifications picks the recipient by it. */
  kind: OfferKind.optional(),
  /** T1821, additive: the job facts the offer text names. Absent on events from before it; consumers fall back to generic text. */
  restaurantName: z.string().min(1).max(200).optional(),
  positionCode: PositionCode.optional(),
  startAt: IsoDateTime.optional(),
  endAt: IsoDateTime.optional(),
});
const Match = z.object({
  matchId: Id,
  restaurantId: Id,
  workerUserId: Id,
  shiftId: Id.nullable(),
  reason: z.string().max(200).optional(),
  /** Shift end; Core uses it for the BOOKING grant's expiry on match.confirmed. */
  endAt: IsoDateTime.optional(),
});
const Charge = z.object({ matchId: Id, restaurantId: Id, cents: Cents });

/**
 * Payload schema for every event type. Only `core.user.phone_verified` carries a phone number,
 * and only Notifications may subscribe to it.
 */
export const EVENT_PAYLOADS = {
  'core.restaurant.updated': RestaurantUpdated,
  'core.membership.activated': Membership,
  'core.membership.ended': Membership,
  'core.contact_grant.created': ContactGrant,
  'core.contact_grant.revoked': ContactGrant,
  'core.user.phone_verified': z.object({ userId: Id, phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/) }),
  'workforce.shift.published': Shift,
  'workforce.shift.assigned': Shift,
  'workforce.shift.changed': Shift,
  'workforce.shift.cancelled': Shift,
  'workforce.time_off.requested': TimeOffRequestEvent,
  'workforce.time_off.approved': TimeOffRequestEvent,
  'workforce.time_off.rejected': TimeOffRequestEvent,
  'workforce.time_off.cancelled': TimeOffRequestEvent,
  'workforce.swap.requested': SwapRequestEvent,
  'workforce.swap.approved': SwapRequestEvent,
  'workforce.swap.rejected': SwapRequestEvent,
  'workforce.swap.cancelled': SwapRequestEvent,
  /**
   * Full availability state of one worker. `windows` is what the restaurants in `sharedWith` may see.
   * `ownWindows` (T1400, optional: older producers omit it) is the worker's own stated windows whether or not any
   * restaurant was shared with; Marketplace keeps them apart and uses them only for the worker's own view.
   */
  'calendar.availability.updated': z.object({
    userId: Id,
    sharedWith: z.array(Id),
    windows: z.array(TimeRange),
    ownWindows: z.array(TimeRange).optional(),
  }),
  'calendar.occupancy.reserved': Occupancy,
  'calendar.occupancy.released': Occupancy,
  'calendar.occupancy.conflict': OccupancyConflict,
  'marketplace.posting.created': Posting,
  'marketplace.posting.filled': Posting,
  'marketplace.posting.cancelled': Posting,
  'marketplace.offer.created': Offer,
  'marketplace.offer.accepted': Offer,
  'marketplace.offer.declined': Offer,
  'marketplace.offer.expired': Offer,
  'marketplace.match.created': Match,
  'marketplace.match.confirmed': Match,
  'marketplace.match.failed': Match,
  'marketplace.match.completed': Match.extend({
    /** The restaurant's proposed worked minutes (scheduled unless adjusted, then `reason` says why). */
    confirmedMinutes: z.number().int().min(0).max(1440),
    /** Frozen on the offer: what Payments charges per hour, whatever the posting says later. */
    hourlyRateCents: RateCents,
    /** Shift length as posted; the base for the allowed hours adjustment. */
    scheduledMinutes: z.number().int().min(1).max(1440),
    /** Display name at completion, so Payments can list earnings without a restaurant read model. */
    restaurantName: z.string().min(1).max(200).optional(),
  }),
  'marketplace.rating.created': z.object({ matchId: Id, stars: z.number().int().min(1).max(5) }),
  /**
   * A worker profile was created or saved (T1208), so Core knows who has one (sidebar). Ids and flags only: no name,
   * phone, photo or towns; enqueue() parses the payload, so any other key is stripped before it reaches the outbox.
   * Routed to Core only.
   */
  'marketplace.profile.updated': z.object({ userId: Id, hasProfile: z.literal(true), discoverable: z.boolean().optional() }),
  'payments.charge.succeeded': Charge,
  /** autoPaid and shiftEndAt are additive (T1106): older producers omit them, so the defaults keep them valid. */
  'payments.charge.failed': Charge.extend({
    autoPaid: z.boolean().default(false),
    shiftEndAt: IsoDateTime.optional(),
  }),
  'payments.payout.created': z.object({ matchId: Id, workerUserId: Id, cents: Cents }),
  /**
   * Something needs a person (T805): ledger/Stripe mismatch, a dispute, a chargeback, or a worker transfer Stripe
   * keeps rejecting (TRANSFER_REJECTED, T1303). Ids only, no personal data.
   */
  'payments.alert.raised': z.object({
    kind: z.enum(['LEDGER_MISMATCH', 'AMOUNT_MISMATCH', 'DISPUTE_OPENED', 'CHARGEBACK', 'TRANSFER_REJECTED']),
    paymentId: Id,
    matchId: Id,
  }),
} as const;

export type EventType = keyof typeof EVENT_PAYLOADS;
export const EVENT_TYPES = Object.keys(EVENT_PAYLOADS) as EventType[];
export type EventPayload<T extends EventType> = z.infer<(typeof EVENT_PAYLOADS)[T]>;
export type TypedEvent<T extends EventType> = Omit<EventEnvelope, 'type' | 'data'> & {
  type: T;
  data: EventPayload<T>;
};

export class UnknownEventTypeError extends Error {
  constructor(type: string) {
    super(`unknown event type: ${type}`);
    this.name = 'UnknownEventTypeError';
  }
}

/** Validates an envelope and its payload. Throws ZodError (or UnknownEventTypeError). */
export function parseEvent(value: unknown): TypedEvent<EventType> {
  const env = EventEnvelope.parse(value);
  if (!Object.prototype.hasOwnProperty.call(EVENT_PAYLOADS, env.type)) {
    throw new UnknownEventTypeError(env.type);
  }
  const type = env.type as EventType;
  const data = EVENT_PAYLOADS[type].parse(env.data) as EventPayload<EventType>;
  return { ...env, type, data };
}
