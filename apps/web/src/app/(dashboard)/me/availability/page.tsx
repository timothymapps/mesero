import { esPR } from '@mesero/ui/i18n';
import PageHeader from 'components/common/PageHeader';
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
      <PageHeader title={esPR.me.availability.title} subtitle={esPR.me.availability.subtitle} />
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
