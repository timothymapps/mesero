'use server';
// Server Actions for hiring (UI in T208). The actor is ALWAYS the session user; inputs are ids only.
import { z } from 'zod';
import { db } from 'lib/db';
import { env } from 'lib/env';
import { getSession } from 'lib/session';
import { HiringError, acceptInvite, confirmInvitedMembership, transitionMembership } from '../server/hiring/service';

export type HiringResult = { ok: true; membershipId: string; status: string } | { ok: false; code: string };

const MembershipId = z.string().min(1).max(64);
const Target = z.enum(['ACTIVE', 'REJECTED', 'ENDED']);

async function run(fn: (userId: string) => Promise<{ id: string; status: string }>): Promise<HiringResult> {
  const user = await getSession();
  if (!user) return { ok: false, code: 'UNAUTHENTICATED' };
  try {
    const m = await fn(user.id);
    return { ok: true, membershipId: m.id, status: m.status };
  } catch (e) {
    if (e instanceof HiringError) return { ok: false, code: e.code };
    throw e;
  }
}

/** Owner: hire / reject / end. */
export async function setMembershipStatus(membershipId: unknown, to: unknown): Promise<HiringResult> {
  const id = MembershipId.safeParse(membershipId);
  const target = Target.safeParse(to);
  if (!id.success || !target.success) return { ok: false, code: 'INVALID_INPUT' };
  return run((userId) =>
    transitionMembership(db(), userId, id.data, target.data, { subscriptionRequired: env().SUBSCRIPTION_REQUIRED }),
  );
}

/** Worker: redeem an invite link token ("unirme con clave"). */
export async function acceptInviteAction(token: unknown): Promise<HiringResult> {
  return run((userId) => acceptInvite(db(), userId, token));
}

/** Worker: confirm an INVITED membership. */
export async function confirmMembershipAction(membershipId: unknown): Promise<HiringResult> {
  const id = MembershipId.safeParse(membershipId);
  if (!id.success) return { ok: false, code: 'INVALID_INPUT' };
  return run((userId) => confirmInvitedMembership(db(), userId, id.data));
}
