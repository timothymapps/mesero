// Hiring (T207): invite acceptance and membership transitions, with ContactGrant side effects and outbox events.
// Every function takes the Prisma client explicitly (tests use a throwaway schema) and the actor from the caller,
// who MUST take it from the session.
import type { Membership, MembershipStatus, PrismaClient } from '../../generated/prisma/client';
import { assertMembership, AuthzError } from '../authz/core';
import { isEntitledStatus } from '../billing/entitlements';
import { outboxFor, type CoreTx } from '../events/outbox';
import { hashInviteToken, isWellFormedInviteToken } from '../invites/token';
import { canTransition, statusAfterInvite } from './machine';

export type HiringCode =
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INVALID_TRANSITION'
  | 'PHONE_NOT_VERIFIED'
  | 'SEAT_LIMIT'
  | 'CONFLICT'
  | 'INVITE_INVALID'
  | 'INVITE_EXPIRED'
  | 'ALREADY_MEMBER';

export class HiringError extends Error {
  readonly code: HiringCode;
  constructor(code: HiringCode) {
    super(code);
    this.name = 'HiringError';
    this.code = code;
  }
}

export interface HiringOptions {
  /** SUBSCRIPTION_REQUIRED. Seat limits apply only when true. */
  subscriptionRequired: boolean;
  now?: Date;
}

type OwnerTarget = Exclude<MembershipStatus, 'INVITED' | 'PENDING'>;

async function membershipEvent(
  tx: CoreTx,
  emit: ReturnType<typeof outboxFor>,
  type: 'core.membership.activated' | 'core.membership.ended',
  m: Membership,
) {
  const user = await tx.user.findUniqueOrThrow({ where: { id: m.userId }, select: { name: true } });
  await emit({
    type,
    tenantId: m.restaurantId,
    aggregateId: m.id,
    aggregateVersion: m.version,
    data: {
      membershipId: m.id,
      userId: m.userId,
      restaurantId: m.restaurantId,
      engagement: m.engagement,
      displayName: user.name,
      role: m.role,
    },
  });
}

/** Optimistic update: succeeds only if status and version are unchanged since we read them. */
async function guardedUpdate(tx: CoreTx, m: Membership, data: Partial<Membership>): Promise<Membership> {
  const { count } = await tx.membership.updateMany({
    where: { id: m.id, status: m.status, version: m.version },
    data: { ...data, version: { increment: 1 } },
  });
  if (count !== 1) throw new HiringError('CONFLICT');
  return tx.membership.findUniqueOrThrow({ where: { id: m.id } });
}

async function assertSeatAvailable(tx: CoreTx, restaurantId: string) {
  // Serialize hires per restaurant so two concurrent hires can't both take the last seat.
  await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `seats:${restaurantId}`);
  const sub = await tx.subscription.findUnique({ where: { restaurantId } });
  const limit = sub && isEntitledStatus(sub.status) ? sub.seatLimit : 0;
  const used = await tx.membership.count({ where: { restaurantId, status: 'ACTIVE', role: { not: 'OWNER' } } });
  if (used >= limit) throw new HiringError('SEAT_LIMIT');
}

/**
 * Owner-driven transitions: hire (PENDING|ENDED → ACTIVE), reject (PENDING → REJECTED), end (ACTIVE → ENDED).
 * → ACTIVE needs a verified phone and (flag on) a free seat; creates a HIRE ContactGrant.
 * → ENDED revokes the membership's HIRE grants.
 */
export async function transitionMembership(
  prisma: PrismaClient,
  actorUserId: string,
  membershipId: string,
  to: OwnerTarget,
  opts: HiringOptions,
): Promise<Membership> {
  const now = opts.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const m = await tx.membership.findUnique({ where: { id: membershipId } });
    if (!m) throw new HiringError('NOT_FOUND');
    try {
      await assertMembership(tx, actorUserId, m.restaurantId, ['OWNER']);
    } catch (e) {
      if (e instanceof AuthzError) throw new HiringError(e.code === 'FORBIDDEN' ? 'FORBIDDEN' : 'NOT_FOUND');
      throw e;
    }
    if (m.role === 'OWNER' || m.userId === actorUserId) throw new HiringError('INVALID_TRANSITION');
    if (!canTransition(m.status, to, 'OWNER')) throw new HiringError('INVALID_TRANSITION');
    const emit = outboxFor(prisma, tx);

    if (to === 'ACTIVE') {
      const worker = await tx.user.findUnique({ where: { id: m.userId }, select: { phoneNumberVerified: true } });
      if (worker?.phoneNumberVerified !== true) throw new HiringError('PHONE_NOT_VERIFIED');
      if (opts.subscriptionRequired) await assertSeatAvailable(tx, m.restaurantId);
      const updated = await guardedUpdate(tx, m, { status: 'ACTIVE', hiredAt: now, endedAt: null });
      const grant = await tx.contactGrant.create({
        data: { restaurantId: m.restaurantId, workerUserId: m.userId, reason: 'HIRE', sourceId: m.id, createdAt: now },
      });
      await membershipEvent(tx, emit, 'core.membership.activated', updated);
      await emit({
        type: 'core.contact_grant.created',
        tenantId: m.restaurantId,
        aggregateId: grant.id,
        aggregateVersion: 1,
        data: { grantId: grant.id, restaurantId: m.restaurantId, workerUserId: m.userId, reason: 'HIRE' },
      });
      return updated;
    }

    if (to === 'ENDED') {
      const updated = await guardedUpdate(tx, m, { status: 'ENDED', endedAt: now });
      const grants = await tx.contactGrant.findMany({
        where: { restaurantId: m.restaurantId, workerUserId: m.userId, reason: 'HIRE', sourceId: m.id, revokedAt: null },
      });
      await tx.contactGrant.updateMany({ where: { id: { in: grants.map((g) => g.id) } }, data: { revokedAt: now } });
      await membershipEvent(tx, emit, 'core.membership.ended', updated);
      for (const g of grants) {
        await emit({
          type: 'core.contact_grant.revoked',
          tenantId: m.restaurantId,
          aggregateId: g.id,
          aggregateVersion: 2,
          data: { grantId: g.id, restaurantId: g.restaurantId, workerUserId: g.workerUserId, reason: g.reason },
        });
      }
      return updated;
    }

    return guardedUpdate(tx, m, { status: to });
  });
}

/** The member confirms a membership they were invited into (INVITED → PENDING). */
export async function confirmInvitedMembership(
  prisma: PrismaClient,
  userId: string,
  membershipId: string,
): Promise<Membership> {
  return prisma.$transaction(async (tx) => {
    const m = await tx.membership.findUnique({ where: { id: membershipId } });
    if (!m || m.userId !== userId) throw new HiringError('NOT_FOUND');
    if (!canTransition(m.status, 'PENDING', 'SELF')) throw new HiringError('INVALID_TRANSITION');
    return guardedUpdate(tx, m, { status: 'PENDING' });
  });
}

/**
 * A signed-in user redeems an invite link. Single use: the invite becomes ACCEPTED and the membership PENDING
 * (the owner then hires or rejects). Unknown/used/revoked tokens all give INVITE_INVALID.
 */
export async function acceptInvite(
  prisma: PrismaClient,
  userId: string,
  token: unknown,
  now: Date = new Date(),
): Promise<Membership> {
  if (!isWellFormedInviteToken(token)) throw new HiringError('INVITE_INVALID');
  const tokenHash = hashInviteToken(token);
  // Returns 'EXPIRED' instead of throwing so the EXPIRED mark commits; the error is raised after.
  const result = await prisma.$transaction(async (tx): Promise<Membership | 'EXPIRED'> => {
    const invite = await tx.invite.findUnique({ where: { tokenHash } });
    if (!invite || invite.status !== 'OPEN') throw new HiringError('INVITE_INVALID');
    if (invite.expiresAt <= now) {
      await tx.invite.updateMany({ where: { id: invite.id, status: 'OPEN' }, data: { status: 'EXPIRED' } });
      return 'EXPIRED';
    }
    if (invite.role === 'OWNER') throw new HiringError('INVITE_INVALID');

    const existing = await tx.membership.findUnique({
      where: { userId_restaurantId: { userId, restaurantId: invite.restaurantId } },
    });
    if (statusAfterInvite(existing?.status ?? null) === 'ALREADY_MEMBER') throw new HiringError('ALREADY_MEMBER');

    const { count } = await tx.invite.updateMany({
      where: { id: invite.id, status: 'OPEN' },
      data: { status: 'ACCEPTED', acceptedByUserId: userId },
    });
    if (count !== 1) throw new HiringError('INVITE_INVALID');

    if (!existing) {
      return tx.membership.create({
        data: { userId, restaurantId: invite.restaurantId, role: invite.role, status: 'PENDING' },
      });
    }
    if (existing.status === 'PENDING') return existing;
    return guardedUpdate(tx, existing, { status: 'PENDING', role: invite.role });
  });
  if (result === 'EXPIRED') throw new HiringError('INVITE_EXPIRED');
  return result;
}

/**
 * Scheduled purge: expire OPEN invites past their date, delete invites that are no longer usable
 * (expired/revoked/accepted) once past expiry, and drop any stored contact. Returns counts.
 */
export async function purgeInvites(prisma: PrismaClient, now: Date = new Date()) {
  return prisma.$transaction(async (tx) => {
    const expired = await tx.invite.updateMany({
      where: { status: 'OPEN', expiresAt: { lte: now } },
      data: { status: 'EXPIRED', contactEncrypted: null },
    });
    const scrubbed = await tx.invite.updateMany({
      where: { status: { not: 'OPEN' }, contactEncrypted: { not: null } },
      data: { contactEncrypted: null },
    });
    const deleted = await tx.invite.deleteMany({
      where: { status: { in: ['EXPIRED', 'REVOKED'] }, expiresAt: { lte: now } },
    });
    return { expired: expired.count, scrubbed: scrubbed.count, deleted: deleted.count };
  });
}
