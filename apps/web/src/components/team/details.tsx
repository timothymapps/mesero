// "Ver detalles" entries for the Equipo rows (T1702). An employee who has a worker profile that this restaurant can
// see (Marketplace's public summary, as on the restaurant's own offers) gets the full profile; anyone else gets what
// the row already shows: name, role, engagement and status. Never the phone: it stays behind RevealPhoneButton on
// the row, and the sheet has no decision buttons.
import type { WorkerSummaryDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import type { DetailEntry } from 'components/common/DetailsBrowser';
import { PhotoCarousel } from 'components/common/PhotoCarousel';
import { WorkerDetails } from 'components/common/ProfileDetails';
import type { TeamMemberRow } from './types';

function MemberFacts({ member }: { member: TeamMemberRow }) {
  return (
    <section className="flex flex-col gap-1 rounded-control bg-muted p-3 text-sm text-foreground">
      <p>{`${esPR.team.roles[member.role]} · ${esPR.team.engagements[member.engagement]} · ${esPR.team.statuses[member.status]}`}</p>
      {member.phoneVerified ? <p>{esPR.team.phoneVerified}</p> : null}
    </section>
  );
}

export function teamMemberDetailEntry(member: TeamMemberRow, worker: WorkerSummaryDto | undefined): DetailEntry {
  const facts = <MemberFacts member={member} />;
  return {
    id: member.membershipId,
    title: member.name,
    content: worker ? (
      <WorkerDetails
        name={member.name}
        photoUrl={worker.photoUrl}
        galleryUrls={worker.galleryUrls}
        ratingAvg={worker.ratingAvg}
        ratingCount={worker.ratingCount}
        positions={worker.positions}
        cuisineTypes={worker.cuisineTypes}
        bio={worker.bio}
        extra={facts}
      />
    ) : (
      <div className="flex flex-col gap-4">
        <PhotoCarousel photos={[]} name={member.name} />
        <p className="text-2xl font-semibold text-foreground">{member.name}</p>
        {facts}
        <p className="text-sm text-muted-foreground">{esPR.common.details.team.noProfile}</p>
      </div>
    ),
  };
}
