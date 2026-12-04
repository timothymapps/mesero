// The restaurant's shifts: mark worked, rate, block and report (T611). Owners and managers only.
import { notFound } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { loadMatches, loadOwnRatings } from 'components/ratings/load';
import { RestaurantRatings } from 'components/ratings/RestaurantRatings';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext } from 'server/clients';

export const metadata = { title: esPR.ratings.restaurantTitle };

type RestaurantRatingsPageProps = {
  params: Promise<{ restaurantId: string }>;
};

export default async function RestaurantRatingsPage({ params }: RestaurantRatingsPageProps) {
  const { restaurantId } = await params;
  const user = await requireUser();

  let membership: Awaited<ReturnType<typeof requireMembership>>['membership'];
  try {
    ({ membership } = await requireMembership(restaurantId, ['OWNER', 'MANAGER']));
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  const ctx = restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  const matches = await loadMatches(ctx, { role: 'restaurant' });
  const completedIds = (matches ?? []).filter((m) => m.status === 'COMPLETED').map((m) => m.id);
  const ratings = await loadOwnRatings(ctx, completedIds, 'RESTAURANT');

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.ratings.restaurantTitle}</h1>
        <p className="text-sm text-gray-600">{esPR.ratings.restaurantSubtitle}</p>
      </header>
      <RestaurantRatings restaurantId={restaurantId} matches={matches} ratings={ratings} now={new Date().toISOString()} />
    </section>
  );
}
