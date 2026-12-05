import type { WorkerSummaryDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { DetailsBrowser, ViewDetailsButton } from 'components/common/DetailsBrowser';
import { teamMemberDetailEntry } from './details';
import { MemberActions } from './MemberActions';
import { RevealPhoneButton } from './RevealPhoneButton';
import { groupMembers, type TeamMemberRow } from './types';

type TeamListProps = {
  restaurantId: string;
  members: readonly TeamMemberRow[];
  /** True only when the server confirmed the viewer is the active owner. */
  canReveal: boolean;
  /** Worker profiles this restaurant can see, by user id (T1702 "Ver detalles"); members without one show the row facts. */
  workers?: ReadonlyMap<string, WorkerSummaryDto>;
};

/** Renders already-loaded, privacy-safe rows grouped by status. Holds no data access of its own. */
export function TeamList({ restaurantId, members, canReveal, workers }: TeamListProps) {
  if (members.length === 0) {
    return <p className="text-sm text-gray-600">{esPR.team.empty}</p>;
  }

  const groups = groupMembers(members).filter((group) => group.members.length > 0);
  // Sheet order follows the page order (sections, then rows).
  const entries = groups.flatMap((group) => group.members.map((m) => teamMemberDetailEntry(m, workers?.get(m.workerUserId))));

  return (
    <DetailsBrowser entries={entries}>
      <div className="flex flex-col gap-8">
        {groups.map((group) => (
          <section key={group.status} aria-labelledby={`team-${group.status}`} className="flex flex-col gap-3">
            <h2 id={`team-${group.status}`} className="text-base font-semibold text-gray-900">
              {esPR.team.sections[group.status]}
            </h2>
            <ul className="flex flex-col divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
              {group.members.map((member) => (
                <li key={member.membershipId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-gray-900">{member.name}</span>
                      {member.phoneVerified ? (
                        <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-800">
                          {esPR.team.phoneVerified}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-sm text-gray-600">
                      {esPR.team.roles[member.role]} · {esPR.team.engagements[member.engagement]} ·{' '}
                      {esPR.team.statuses[member.status]}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <ViewDetailsButton id={member.membershipId} name={member.name} />
                    {canReveal && member.status === 'ACTIVE' ? (
                      <RevealPhoneButton restaurantId={restaurantId} workerUserId={member.workerUserId} />
                    ) : null}
                    <MemberActions membershipId={member.membershipId} status={member.status} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </DetailsBrowser>
  );
}
