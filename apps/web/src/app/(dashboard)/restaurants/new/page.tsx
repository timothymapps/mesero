import { esPR } from '@mesero/ui/i18n';
import { RestaurantForm } from 'components/Forms/RestaurantForm';
import { requireUser } from 'lib/session';

export const metadata = { title: esPR.owner.restaurants.createTitle };

export default async function NewRestaurantPage() {
  await requireUser();
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-gray-900">{esPR.owner.restaurants.createTitle}</h1>
      <div className="max-w-xl rounded-lg border border-gray-200 bg-white p-6">
        <RestaurantForm mode="create" />
      </div>
    </section>
  );
}
