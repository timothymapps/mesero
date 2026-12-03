import { notFound } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { TeamList } from 'components/team/TeamList';
import type { TeamMemberRow } from 'components/team/types';
import { db } from 'lib/db';
import { requireUser } from 'lib/session';
import { AuthzError, requireOwner } from '../../../../server/authz';

export const metadata = { title: esPR.team.title };

type TeamPageProps = { params: Promise<{ restaurantId: string }> };

export default async function TeamPage({ params }: TeamPageProps) {
  const { restaurantId } = await params;
  await requireUser();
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
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">
          {esPR.team.title}: {restaurant.name}
        </h1>
        <p className="text-sm text-gray-600">{esPR.team.subtitle}</p>
      </header>
      {/* The viewer passed requireOwner above, so the phone reveal may be offered on ACTIVE rows. */}
      <TeamList restaurantId={restaurant.id} members={members} canReveal />
    </section>
  );
}
