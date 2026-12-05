// Core event builders (T211). Payloads carry public fields only; the phone appears in exactly one event,
// core.user.phone_verified, which is routed to Notifications only.
import { knownCuisineTypes, type TownCode } from '@mesero/contracts';
import type { Membership, Restaurant } from '../../generated/prisma/client';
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
      // T1701: photos of the place and the menu, public like the logo (never an address or a phone).
      placePhotoUrls: r.placePhotoUrls,
      menuUrl: r.menuUrl,
      tipPolicy: r.tipPolicy,
      tipNote: r.tipNote,
      cuisineTypes: knownCuisineTypes(r.cuisineTypes),
      isListed: r.isListed,
      version: r.version,
    },
  });
}

/**
 * `core.membership.activated` for the OWNER created with a restaurant (T1106). Hires go through hiring; this is the one
 * membership that does not. Workforce ignores OWNER memberships; Notifications keeps the owner list from them.
 */
export function emitOwnerActivated(emit: Emit, m: Membership, displayName: string) {
  return emit({
    type: 'core.membership.activated',
    tenantId: m.restaurantId,
    aggregateId: m.id,
    aggregateVersion: m.version,
    data: { membershipId: m.id, userId: m.userId, restaurantId: m.restaurantId, engagement: m.engagement, displayName, role: 'OWNER' },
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
