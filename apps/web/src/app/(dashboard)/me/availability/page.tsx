import { esPR } from '@mesero/ui/i18n';
import { AvailabilityEditor } from 'components/me/AvailabilityEditor';
import { SharingToggles } from 'components/me/SharingToggles';
import { listMyActiveRestaurants } from 'components/me/actions';
import { requireUser } from 'lib/session';
import { calendar, workerContext } from 'server/clients';
import type { MyAvailabilityDto } from '@mesero/contracts';

export const metadata = { title: esPR.me.availability.title };

export default async function MyAvailabilityPage() {
  const user = await requireUser();
  let availability: MyAvailabilityDto | null = null;
  try {
    availability = await calendar().myAvailability(workerContext(user.id));
  } catch {
    availability = null;
  }
  const restaurantsResult = await listMyActiveRestaurants();
  const restaurants = restaurantsResult.ok ? restaurantsResult.data : [];

  return (
    <section className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.me.availability.title}</h1>
        <p className="text-sm text-gray-600">{esPR.me.availability.subtitle}</p>
      </header>
      {availability ? (
        <>
          <AvailabilityEditor initialRules={availability.rules} />
          <SharingToggles
            restaurants={restaurants.map((r) => ({ restaurantId: r.restaurantId, name: r.name }))}
            sharedWith={availability.sharedWith}
          />
        </>
      ) : (
        <p role="alert" className="text-sm text-red-700">{esPR.me.availability.loadError}</p>
      )}
    </section>
  );
}
