// Membership state machine (MIGRATION_PLAN Appendix D). Pure: no I/O.
import type { MembershipStatus } from '../../generated/prisma/client';

/** OWNER = the ACTIVE owner of the restaurant; SELF = the member themself. */
export type Actor = 'OWNER' | 'SELF';

export interface Edge {
  from: MembershipStatus;
  to: MembershipStatus;
  actor: Actor;
}

export const EDGES: readonly Edge[] = [
  { from: 'INVITED', to: 'PENDING', actor: 'SELF' },
  { from: 'PENDING', to: 'ACTIVE', actor: 'OWNER' },
  { from: 'PENDING', to: 'REJECTED', actor: 'OWNER' },
  { from: 'ACTIVE', to: 'ENDED', actor: 'OWNER' },
  { from: 'ENDED', to: 'ACTIVE', actor: 'OWNER' }, // rehire
];

export function canTransition(from: MembershipStatus, to: MembershipStatus, actor: Actor): boolean {
  return EDGES.some((e) => e.from === from && e.to === to && e.actor === actor);
}

/**
 * Accepting a valid invite (an explicit owner action) (re)opens the membership as PENDING.
 * ACTIVE members cannot "accept" again; a PENDING one stays PENDING.
 */
export function statusAfterInvite(current: MembershipStatus | null): 'PENDING' | 'ALREADY_MEMBER' {
  return current === 'ACTIVE' ? 'ALREADY_MEMBER' : 'PENDING';
}
