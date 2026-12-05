// Request-bound authorization helpers for Server Components, Server Actions and route handlers.
// Identity comes from the session; roles and grants are read from the database on every request.
import 'server-only';
import { cache } from 'react';
import type { Role } from '../../generated/prisma/client';
import { db } from '../../lib/db';
import { env } from '../../lib/env';
import { getSession, type SessionUser } from '../../lib/session';
import * as core from './core';

export { AuthzError, type AuthzCode, type RestaurantLocation, type RevealDecision } from './core';

/** Per-request dedup only: a role change or firing takes effect on the next request (E8). */
const activeMembership = cache((userId: string, restaurantId: string) =>
  core.findActiveMembership(db(), userId, restaurantId),
);

async function currentUser(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) throw new core.AuthzError('UNAUTHENTICATED');
  return user;
}

export async function requireMembership(restaurantId: string, roles?: readonly Role[]) {
  const user = await currentUser();
  const membership = await activeMembership(user.id, restaurantId);
  if (!membership) throw new core.AuthzError('NOT_FOUND');
  if (roles && !roles.includes(membership.role)) throw new core.AuthzError('FORBIDDEN');
  return { user, membership };
}

export function requireOwner(restaurantId: string) {
  return requireMembership(restaurantId, ['OWNER']);
}

export async function canRevealPhone(restaurantId: string, workerId: string): Promise<boolean> {
  const user = await getSession();
  if (!user) return false;
  return (await core.canRevealPhone(db(), user.id, restaurantId, workerId)).ok;
}

/**
 * Owner-only and boolean-only (T1302): the subset of `workerIds` with a live contact grant here, used to decide whether
 * a booking card shows "Ver teléfono". Non-owners get an empty set. The phone still only comes from revealPhone.
 */
export async function workersWithLiveGrant(restaurantId: string, workerIds: readonly string[]): Promise<Set<string>> {
  const { membership } = await requireMembership(restaurantId);
  if (membership.role !== 'OWNER') return new Set();
  return core.workersWithLiveGrant(db(), restaurantId, workerIds);
}

/**
 * The restaurant's address and pin for the signed-in viewer (T1500), or null: active members and gig workers with a
 * live booking there (until 24 h after the shift) only; see core.canSeeLocation. Never put the result in a DTO, an
 * event or a log line.
 */
export async function revealLocation(restaurantId: string): Promise<core.RestaurantLocation | null> {
  const user = await getSession();
  if (!user) return null;
  return core.revealLocation(db(), user.id, restaurantId, { grantAfterShiftDays: env().CONTACT_GRANT_AFTER_SHIFT_DAYS });
}

/** Owner-only: returns the worker's phone and records the access. Throws AuthzError otherwise. */
export async function revealPhone(restaurantId: string, workerId: string): Promise<string> {
  const user = await currentUser();
  return core.revealPhone(db(), user.id, restaurantId, workerId);
}
