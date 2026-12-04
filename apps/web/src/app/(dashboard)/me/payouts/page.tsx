import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { PayoutStatusCard } from 'components/payouts/PayoutStatusCard';
import { requireUser } from 'lib/session';
import { payments, ServiceError, workerContext } from '../../../../server/clients';

export const metadata = { title: esPR.payouts.title };

export default async function PayoutsPage() {
  const user = await requireUser();
  let card: ReactNode;
  try {
    const account = await payments().myAccount(workerContext(user.id));
    card = <PayoutStatusCard state={account.payoutsEnabled ? 'active' : 'pending'} />;
  } catch (e) {
    // 404 NOT_FOUND means onboarding was never started; anything else is an outage.
    card =
      e instanceof ServiceError && e.code === 'NOT_FOUND' ? (
        <PayoutStatusCard state="none" />
      ) : (
        <p role="alert" className="text-sm text-red-700">
          {esPR.payouts.unavailable}
        </p>
      );
  }
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.payouts.title}</h1>
        <p className="text-sm text-gray-600">{esPR.payouts.subtitle}</p>
      </header>
      {card}
    </section>
  );
}
