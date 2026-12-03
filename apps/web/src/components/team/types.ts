// Privacy-safe view model for the owner team list. Deliberately has NO phone/email/address field:
// the phone only reaches the browser through revealPhoneAction after an explicit click.
export type MembershipStatusValue = 'INVITED' | 'PENDING' | 'ACTIVE' | 'ENDED' | 'REJECTED';
export type RoleValue = 'OWNER' | 'MANAGER' | 'STAFF';
export type EngagementValue = 'PERMANENT' | 'GIG';

export type TeamMemberRow = {
  membershipId: string;
  workerUserId: string;
  name: string;
  role: RoleValue;
  status: MembershipStatusValue;
  engagement: EngagementValue;
  phoneVerified: boolean;
};

/** Display order of the team page sections. */
export const STATUS_ORDER = ['PENDING', 'ACTIVE', 'INVITED', 'ENDED', 'REJECTED'] as const satisfies readonly MembershipStatusValue[];

export type TeamGroup = { status: (typeof STATUS_ORDER)[number]; members: TeamMemberRow[] };

export function groupMembers(members: readonly TeamMemberRow[]): TeamGroup[] {
  return STATUS_ORDER.map((status) => ({ status, members: members.filter((m) => m.status === status) }));
}
