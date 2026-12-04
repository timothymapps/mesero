import { esPR } from '@mesero/ui/i18n';
import { RestaurantForm } from 'components/Forms/RestaurantForm';
import { requireUser } from 'lib/session';
import PageHeader from 'components/common/PageHeader';

export const metadata = { title: esPR.owner.restaurants.createTitle };

export default async function NewRestaurantPage() {
  await requireUser();
  return (
    <section className="flex flex-col gap-6">
      <PageHeader title={esPR.owner.restaurants.createTitle} />
      <div className="max-w-xl rounded-panel border border-border bg-card p-6 shadow-soft">
        <RestaurantForm mode="create" />
      </div>
    </section>
  );
}
