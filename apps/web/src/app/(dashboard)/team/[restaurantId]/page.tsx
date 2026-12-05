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

  // "Ver detalles" (T1702): the worker profiles this restaurant already sees on its own offers and applications
  // (Marketplace's WorkerSummaryDto: no phone). Best effort: if Marketplace is down, the sheet shows the row facts.
  const workers = new Map<string, WorkerSummaryDto>();
  try {
    const offers = await marketplace().listOffers(restaurantContext({ userId: user.id, restaurantId, role: 'OWNER' }), { role: 'restaurant' });
    for (const offer of offers) if (offer.worker && !workers.has(offer.workerUserId)) workers.set(offer.workerUserId, offer.worker);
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
