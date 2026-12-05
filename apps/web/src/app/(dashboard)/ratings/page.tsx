// The worker's completed shifts to rate (T611). The session user is the worker; no restaurant context.
import { esPR } from '@mesero/ui/i18n';
import { loadMatches, loadOwnRatings, loadRestaurantNames } from 'components/ratings/load';
import { WorkerRatings } from 'components/ratings/WorkerRatings';
import { requireUser } from 'lib/session';
import { workerContext } from 'server/clients';

export const metadata = { title: esPR.ratings.workerTitle };

export default async function WorkerRatingsPage() {
  const user = await requireUser();
  const ctx = workerContext(user.id);
  const matches = await loadMatches(ctx, { role: 'worker', status: 'COMPLETED' });
  const ratings = await loadOwnRatings(ctx, (matches ?? []).map((m) => m.id), 'WORKER');
  const restaurantNames = await loadRestaurantNames((matches ?? []).map((m) => m.restaurantId));

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.ratings.workerTitle}</h1>
        <p className="text-sm text-gray-600">{esPR.ratings.workerSubtitle}</p>
      </header>
      <WorkerRatings matches={matches} ratings={ratings} restaurantNames={restaurantNames} />
    </section>
  );
}
