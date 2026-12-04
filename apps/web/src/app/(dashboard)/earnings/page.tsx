import { esPR } from '@mesero/ui/i18n';
import { EarningsList } from 'components/earnings/EarningsList';
import { requireUser } from 'lib/session';
import { payments, ServiceError, ServiceUnavailableError, workerContext } from '../../../server/clients';
import type { EarningsDto } from '@mesero/contracts';

export const metadata = { title: esPR.earnings.title };

export default async function EarningsPage() {
  const user = await requireUser();
  let items: EarningsDto['items'] = [];
  let loadFailed = false;
  try {
    ({ items } = await payments().earnings(workerContext(user.id)));
  } catch (error) {
    if (!(error instanceof ServiceError) && !(error instanceof ServiceUnavailableError)) throw error;
    loadFailed = true;
  }

  const copy = esPR.earnings;
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-600">{copy.subtitle}</p>
      </header>

      {loadFailed ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {copy.unavailable}
        </p>
      ) : (
        <EarningsList items={items} />
      )}

      <p className="text-sm text-gray-600">{copy.tipsNote}</p>
    </section>
  );
}
