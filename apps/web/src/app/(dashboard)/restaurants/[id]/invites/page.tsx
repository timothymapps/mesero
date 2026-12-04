import { notFound } from 'next/navigation';
import PageHeader from 'components/common/PageHeader';
import { esPR } from '@mesero/ui/i18n';
import { InviteCreator } from 'components/owner/InviteCreator';
import { RevokeInviteButton } from 'components/owner/RevokeInviteButton';
import { db } from 'lib/db';
import { requireUser } from 'lib/session';
import { AuthzError, requireOwner } from '../../../../../server/authz';

export const metadata = { title: esPR.owner.invites.title };

type InvitesPageProps = { params: Promise<{ id: string }> };

const DATE_FORMAT = new Intl.DateTimeFormat('es-PR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Puerto_Rico',
});

export default async function RestaurantInvitesPage({ params }: InvitesPageProps) {
  const { id } = await params;
  await requireUser();
  try {
    await requireOwner(id);
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  // Never selects tokenHash: the stored hash is not shown anywhere.
  const invites = await db().invite.findMany({
    where: { restaurantId: id },
    select: { id: true, role: true, status: true, expiresAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const now = Date.now();

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title={esPR.owner.invites.title} />
      <InviteCreator restaurantId={id} />

      {invites.length === 0 ? (
        <p className="text-sm text-gray-600">{esPR.owner.invites.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50 text-left text-gray-700">
              <tr>
                <th className="px-4 py-2 font-medium">{esPR.owner.invites.columns.role}</th>
                <th className="px-4 py-2 font-medium">{esPR.owner.invites.columns.status}</th>
                <th className="px-4 py-2 font-medium">{esPR.owner.invites.columns.expires}</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {invites.map((invite) => {
                const effectiveStatus =
                  invite.status === 'OPEN' && invite.expiresAt.getTime() < now ? 'EXPIRED' : invite.status;
                const roleLabel =
                  invite.role === 'MANAGER' ? esPR.owner.invites.roles.MANAGER : esPR.owner.invites.roles.STAFF;
                return (
                  <tr key={invite.id}>
                    <td className="px-4 py-2 text-gray-900">{roleLabel}</td>
                    <td className="px-4 py-2 text-gray-900">{esPR.owner.invites.statuses[effectiveStatus]}</td>
                    <td className="px-4 py-2 text-gray-700">{DATE_FORMAT.format(invite.expiresAt)}</td>
                    <td className="px-4 py-2">
                      {effectiveStatus === 'OPEN' ? (
                        <RevokeInviteButton restaurantId={id} inviteId={invite.id} />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
