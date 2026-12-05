import { notFound } from 'next/navigation';
import type { WorkerSummaryDto } from '@mesero/contracts';
import PageHeader from 'components/common/PageHeader';
import { esPR } from '@mesero/ui/i18n';
import { TeamList } from 'components/team/TeamList';
import type { TeamMemberRow } from 'components/team/types';
import { db } from 'lib/db';
import { requireUser } from 'lib/session';
import { AuthzError, requireOwner } from '../../../../server/authz';
import { marketplace, restaurantContext, ServiceError, ServiceUnavailableError } from '../../../../server/clients';

export const metadata = { title: esPR.team.title };

type TeamPageProps = { params: Promise<{ restaurantId: string }> };

export default async function TeamPage({ params }: TeamPageProps) {
  const { restaurantId } = await params;
  const user = await requireUser();
  try {
    await requireOwner(restaurantId);
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  // Privacy: only name and the verified flag of the worker are selected. No phone, email or address.
  const [restaurant, memberships] = await Promise.all([
    db().restaurant.findUnique({ where: { id: restaurantId }, select: { id: true, name: true } }),
    db().membership.findMany({
      where: { restaurantId, role: { not: 'OWNER' } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        role: true,
        status: true,
        engagement: true,
        user: { select: { id: true, name: true, phoneNumberVerified: true } },
      },
    }),
  ]);
  if (!restaurant) notFound();

  // "Ver detalles" (T1705): the profiles of this restaurant's own members (Marketplace's WorkerSummaryDto: no phone),
  // whether or not they ever had an offer. Members without a profile are simply absent. Best effort: if Marketplace
  // is down, the sheet shows the row facts. Marketplace takes at most 200 ids per call.
  const workers = new Map<string, WorkerSummaryDto>();
  // Only ACTIVE members are sent (the rows of other statuses show the row facts only). The cap applies after the filter.
  const memberIds = [...new Set(memberships.filter((m) => m.status === 'ACTIVE').map((m) => m.user.id))].slice(0, 200);
  try {
    if (memberIds.length > 0) {
      const summaries = await marketplace().workerSummaries(restaurantContext({ userId: user.id, restaurantId, role: 'OWNER' }), {
        restaurantId,
        userIds: memberIds,
      });
      for (const summary of summaries) workers.set(summary.userId, summary);
    }
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
  }

  const members: TeamMemberRow[] = memberships.map((m) => ({
    membershipId: m.id,
    workerUserId: m.user.id,
    name: m.user.name,
    role: m.role,
    status: m.status,
    engagement: m.engagement,
    phoneVerified: m.user.phoneNumberVerified === true,
  }));

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title={`${esPR.team.title}: ${restaurant.name}`} subtitle={esPR.team.subtitle} />
      {/* The viewer passed requireOwner above, so the phone reveal may be offered on ACTIVE rows. */}
      <TeamList restaurantId={restaurant.id} members={members} canReveal workers={workers} />
    </section>
  );
}
