// Core event builders (T211). Payloads carry public fields only; the phone appears in exactly one event,
// core.user.phone_verified, which is routed to Notifications only.
import type { TownCode } from '@mesero/contracts';
import type { Restaurant } from '../../generated/prisma/client';
import type { outboxFor } from './outbox';

type Emit = ReturnType<typeof outboxFor>;

/** `core.restaurant.updated` — never includes addressLine. */
export function emitRestaurantUpdated(emit: Emit, r: Restaurant) {
  return emit({
    type: 'core.restaurant.updated',
    tenantId: r.id,
    aggregateId: r.id,
    aggregateVersion: r.version,
    data: {
      restaurantId: r.id,
      name: r.name,
      slug: r.slug,
      // Stored as text; enqueue() re-validates against the contract and rolls the change back if invalid.
      townCode: r.townCode as TownCode,
      description: r.description,
      logoUrl: r.logoUrl,
      tipPolicy: r.tipPolicy,
      tipNote: r.tipNote,
      isListed: r.isListed,
      version: r.version,
    },
  });
}

/**
 * `core.user.phone_verified`. Users carry no version column, so the aggregate version is the verification time
 * in whole seconds: monotonic per user, so a re-verified (changed) number supersedes the old one in consumers.
 */
export function emitPhoneVerified(emit: Emit, userId: string, phoneE164: string, at: Date = new Date()) {
  return emit({
    type: 'core.user.phone_verified',
    aggregateId: userId,
    aggregateVersion: Math.floor(at.getTime() / 1000),
    data: { userId, phoneE164 },
  });
}
