// Authorization core (T205). Pure functions over a Prisma client so they can be tested against a real DB.
// Rules: every call reads the database (no long-lived caching of roles or grants); the only dedup is the
// per-request React `cache()` applied in ./index.ts. Session data never carries roles.
import type { PrismaClient, Membership, Role } from '../../generated/prisma/client';

export type AuthzCode = 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND';

export class AuthzError extends Error {
  readonly code: AuthzCode;
  readonly status: 401 | 403 | 404;
  constructor(code: AuthzCode, message?: string) {
    super(message ?? code);
    this.name = 'AuthzError';
    this.code = code;
    this.status = code === 'UNAUTHENTICATED' ? 401 : code === 'FORBIDDEN' ? 403 : 404;
  }
}

type Tx = Pick<PrismaClient, 'membership' | 'contactGrant' | 'contactAccessLog' | 'user'>;

/** The ACTIVE membership of `userId` in `restaurantId`, or null. Only ACTIVE memberships grant anything. */
export async function findActiveMembership(
  prisma: Pick<PrismaClient, 'membership'>,
  userId: string,
  restaurantId: string,
): Promise<Membership | null> {
  const m = await prisma.membership.findUnique({ where: { userId_restaurantId: { userId, restaurantId } } });
  return m && m.status === 'ACTIVE' ? m : null;
}

/**
 * Requires an ACTIVE membership, optionally with one of `roles`.
 * Not a member (or not ACTIVE) → NOT_FOUND, so the restaurant's existence isn't confirmed to outsiders.
 * Member with the wrong role → FORBIDDEN.
 */
export async function assertMembership(
  prisma: Tx,
  userId: string,
  restaurantId: string,
  roles?: readonly Role[],
): Promise<Membership> {
  const m = await findActiveMembership(prisma, userId, restaurantId);
  if (!m) throw new AuthzError('NOT_FOUND');
  if (roles && !roles.includes(m.role)) throw new AuthzError('FORBIDDEN');
  return m;
}

export type RevealDecision = { ok: true; grantId: string } | { ok: false };

/**
 * May `viewerId` see `workerId`'s phone in the context of `restaurantId`?
 * Requires: the viewer is the ACTIVE OWNER of that restaurant, and the restaurant holds an unrevoked,
 * unexpired ContactGrant for the worker. A HIRE grant additionally needs its source membership to still be
 * ACTIVE (defence in depth in case a revocation was missed).
 */
export async function canRevealPhone(
  prisma: Tx,
  viewerId: string,
  restaurantId: string,
  workerId: string,
  now: Date = new Date(),
): Promise<RevealDecision> {
  if (viewerId === workerId) return { ok: false };
  const viewer = await findActiveMembership(prisma, viewerId, restaurantId);
  if (!viewer || viewer.role !== 'OWNER') return { ok: false };

  const grants = await prisma.contactGrant.findMany({
    where: {
      restaurantId,
      workerUserId: workerId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: { createdAt: 'desc' },
  });
  for (const g of grants) {
    if (g.reason === 'BOOKING') return { ok: true, grantId: g.id };
    const source = await prisma.membership.findUnique({ where: { id: g.sourceId } });
    if (
      source &&
      source.status === 'ACTIVE' &&
      source.userId === workerId &&
      source.restaurantId === restaurantId
    ) {
      return { ok: true, grantId: g.id };
    }
  }
  return { ok: false };
}

/**
 * Boolean-only (T1302): which of `workerIds` hold a live contact grant at `restaurantId`. Same rules as
 * canRevealPhone (unrevoked, unexpired; a HIRE grant also needs its source membership ACTIVE), minus the viewer
 * check. Returns worker ids only, never a phone, and runs at most two queries.
 */
export async function workersWithLiveGrant(
  prisma: Tx,
  restaurantId: string,
  workerIds: readonly string[],
  now: Date = new Date(),
): Promise<Set<string>> {
  const live = new Set<string>();
  if (workerIds.length === 0) return live;
  const grants = await prisma.contactGrant.findMany({
    where: {
      restaurantId,
      workerUserId: { in: [...workerIds] },
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { workerUserId: true, reason: true, sourceId: true },
  });
  const hireSourceIds = grants.filter((g) => g.reason === 'HIRE').map((g) => g.sourceId);
  const activeSources = hireSourceIds.length
    ? await prisma.membership.findMany({
        where: { id: { in: hireSourceIds }, restaurantId, status: 'ACTIVE' },
        select: { id: true, userId: true },
      })
    : [];
  const activeKeys = new Set(activeSources.map((m) => `${m.id}|${m.userId}`));
  for (const g of grants) {
    if (g.reason === 'BOOKING' || activeKeys.has(`${g.sourceId}|${g.workerUserId}`)) live.add(g.workerUserId);
  }
  return live;
}

/**
 * Returns the worker's verified phone (E.164) and writes one ContactAccessLog row, in one transaction.
 * Any failed check → NOT_FOUND (no hint about why). This is the ONLY code path that reads a phone number
 * for someone other than its owner.
 */
export async function revealPhone(
  prisma: PrismaClient,
  viewerId: string,
  restaurantId: string,
  workerId: string,
  now: Date = new Date(),
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const decision = await canRevealPhone(tx, viewerId, restaurantId, workerId, now);
    if (!decision.ok) throw new AuthzError('NOT_FOUND');
    const worker = await tx.user.findUnique({
      where: { id: workerId },
      select: { phoneNumber: true, phoneNumberVerified: true },
    });
    if (!worker?.phoneNumber || worker.phoneNumberVerified !== true) throw new AuthzError('NOT_FOUND');
    await tx.contactAccessLog.create({
      data: { restaurantId, viewerUserId: viewerId, workerUserId: workerId, grantId: decision.grantId, at: now },
    });
    return worker.phoneNumber;
  });
}

/** The restaurant's location as revealLocation returns it (T1500). Private: never in a DTO, an event or a log line. */
export interface RestaurantLocation {
  townCode: string;
  addressLine: string | null;
  addressLine2: string | null;
  zipCode: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** A booked gig worker keeps seeing the location until this long after the shift ends (T1500). */
export const LOCATION_AFTER_SHIFT_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type LocationTx = Pick<PrismaClient, 'membership' | 'contactGrant' | 'restaurant'>;

export interface LocationOptions {
  /**
   * CONTACT_GRANT_AFTER_SHIFT_DAYS. BOOKING grants made before T1500 have no shiftEndAt, so their shift end is derived
   * from the expiry (expiresAt = shift end + this many days).
   */
  grantAfterShiftDays: number;
  now?: Date;
}

/**
 * May `viewerId` see the street address / pin of `restaurantId` (T1500)? Yes for:
 * - an ACTIVE member of the restaurant (owner, manager, staff);
 * - a gig worker with a live booking there: an unrevoked BOOKING contact grant (Core creates one only when a match is
 *   confirmed, so CONFIRMED and then COMPLETED/PAID; a FAILED match never gets one), from the moment of booking until
 *   24 h after the booked shift ends.
 * Everyone else: no.
 */
export async function canSeeLocation(
  prisma: LocationTx,
  viewerId: string,
  restaurantId: string,
  opts: LocationOptions,
): Promise<boolean> {
  const now = opts.now ?? new Date();
  if (await findActiveMembership(prisma, viewerId, restaurantId)) return true;
  const grants = await prisma.contactGrant.findMany({
    where: { restaurantId, workerUserId: viewerId, reason: 'BOOKING', revokedAt: null, createdAt: { lte: now } },
    select: { shiftEndAt: true, expiresAt: true },
  });
  return grants.some((g) => {
    const shiftEnd =
      g.shiftEndAt ?? (g.expiresAt ? new Date(g.expiresAt.getTime() - opts.grantAfterShiftDays * DAY_MS) : null);
    return shiftEnd !== null && now.getTime() < shiftEnd.getTime() + LOCATION_AFTER_SHIFT_MS;
  });
}

/**
 * The ONLY path that reads a restaurant's address and pin for someone (T1500); the owner's settings form, behind
 * requireOwner, is the only other reader. Returns null when the viewer may not see it (no hint why) and when the
 * restaurant has neither an address nor a pin.
 */
export async function revealLocation(
  prisma: LocationTx,
  viewerId: string,
  restaurantId: string,
  opts: LocationOptions,
): Promise<RestaurantLocation | null> {
  if (!(await canSeeLocation(prisma, viewerId, restaurantId, opts))) return null;
  const r = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { townCode: true, addressLine: true, addressLine2: true, zipCode: true, latitude: true, longitude: true },
  });
  if (!r) return null;
  const hasPin = r.latitude !== null && r.longitude !== null;
  if (!r.addressLine && !hasPin) return null;
  return {
    townCode: r.townCode,
    addressLine: r.addressLine,
    addressLine2: r.addressLine2,
    zipCode: r.zipCode,
    latitude: hasPin ? Number(r.latitude) : null,
    longitude: hasPin ? Number(r.longitude) : null,
  };
}
