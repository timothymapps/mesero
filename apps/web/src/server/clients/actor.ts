// Scopes Core puts in a service token, decided here and nowhere else (T500; T304 decision).
// Workforce authorizes from scopes alone, so `shifts:write` must only ever reach owners and managers.
import type { CallContext } from './http';

export type RestaurantRole = 'OWNER' | 'MANAGER' | 'STAFF';

const STAFF_SCOPES = ['shifts:read', 'staff:read'] as const;
// search:read and postings:* (Marketplace) are owner/manager only: Marketplace cannot see memberships and trusts it.
const MANAGER_SCOPES = ['shifts:read', 'shifts:write', 'staff:read', 'hours:read', 'availability:read', 'search:read', 'postings:read', 'postings:write', 'offers:read', 'offers:write', 'matches:read', 'matches:write', 'ratings:write', 'profile:write', 'payments:read', 'payments:write'] as const;

// Pago automático (T1105): changing the auto-pay setting is the owner's alone (managers and staff never get it).
const OWNER_SCOPES = [...MANAGER_SCOPES, 'payments:autopay'] as const;

/** Scopes for acting inside a restaurant with an ACTIVE membership of `role`. */
export function restaurantScopes(role: RestaurantRole): readonly string[] {
  if (role === 'STAFF') return STAFF_SCOPES;
  return role === 'OWNER' ? OWNER_SCOPES : MANAGER_SCOPES;
}

/** A call made by a member for their restaurant (Workforce, restaurant-side Calendar reads). */
export function restaurantContext(
  membership: { userId: string; restaurantId: string; role: RestaurantRole },
  requestId?: string,
): CallContext {
  return {
    userId: membership.userId,
    tenantId: membership.restaurantId,
    scopes: restaurantScopes(membership.role),
    ...(requestId ? { requestId } : {}),
  };
}

/** A worker acting on their own data: Calendar (availability, imports, feed, hours), Marketplace profile. No tenant. */
export function workerContext(userId: string, requestId?: string): CallContext {
  return {
    userId,
    scopes: ['availability:read', 'availability:write', 'imports:write', 'profile:read', 'profile:write', 'offers:read', 'offers:write', 'matches:read', 'ratings:write', 'notify:send', 'payments:read', 'payments:write'],
    ...(requestId ? { requestId } : {}),
  };
}
