import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { db } from 'lib/db';
import { requireUser } from 'lib/session';

export const metadata = { title: esPR.owner.restaurants.title };

export default async function RestaurantsPage() {
  const user = await requireUser();
  const memberships = await db().membership.findMany({
    where: { userId: user.id, role: 'OWNER', status: 'ACTIVE' },
    select: { restaurant: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{esPR.owner.restaurants.title}</h1>
          <p className="text-sm text-gray-600">{esPR.owner.restaurants.subtitle}</p>
        </div>
        <Link
          href="/restaurants/new"
          className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
        >
          {esPR.owner.restaurants.create}
        </Link>
      </header>

      {memberships.length === 0 ? (
        <p className="text-sm text-gray-600">{esPR.owner.restaurants.empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
          {memberships.map(({ restaurant }) => (
            <li key={restaurant.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="font-medium text-gray-900">{restaurant.name}</span>
              <span className="flex gap-4 text-sm">
                <Link href={`/restaurants/${restaurant.id}/settings`} className="text-gray-900 underline">
                  {esPR.owner.restaurants.settings}
                </Link>
                <Link href={`/restaurants/${restaurant.id}/invites`} className="text-gray-900 underline">
                  {esPR.owner.restaurants.invites}
                </Link>
                <Link href={`/restaurants/${restaurant.id}/positions`} className="text-gray-900 underline">
                  {esPR.owner.restaurants.positions}
                </Link>
                <Link href={`/payments/${restaurant.id}`} className="text-gray-900 underline">
                  {esPR.owner.restaurants.payments}
                </Link>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
