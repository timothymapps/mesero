import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { PayoutStatusCard } from 'components/payouts/PayoutStatusCard';
import { requireUser } from 'lib/session';
import { readPayoutSetup } from 'server/payouts/status';

export const metadata = { title: esPR.payouts.title };

export default async function PayoutsPage() {
  const user = await requireUser();
  const setup = await readPayoutSetup(user.id);
  const card: ReactNode =
    setup === 'unavailable' ? (
      <p role="alert" className="text-sm text-red-700">
        {esPR.payouts.unavailable}
      </p>
    ) : (
      <PayoutStatusCard state={setup} />
    );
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
