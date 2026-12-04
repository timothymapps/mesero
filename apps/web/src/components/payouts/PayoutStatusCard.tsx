import { esPR } from '@mesero/ui/i18n';
import { PayoutSetupButton } from './PayoutSetupButton';

/** none: no Stripe account yet · pending: account exists, details or payouts not enabled · active: payouts enabled. */
export type PayoutState = 'none' | 'pending' | 'active';

export function PayoutStatusCard({ state }: { state: PayoutState }) {
  const copy = esPR.payouts;
  const text = state === 'active' ? copy.statusActive : state === 'pending' ? copy.statusPending : copy.statusNone;
  return (
    <section aria-labelledby="payout-status-title" className="flex flex-col gap-3 rounded-md border border-gray-200 p-4">
      <h2 id="payout-status-title" className="text-base font-semibold text-gray-900">
        {copy.statusTitle}
      </h2>
      <p className="text-sm text-gray-700">{text}</p>
      {state === 'active' ? null : <PayoutSetupButton label={state === 'none' ? copy.setup : copy.continueSetup} />}
    </section>
  );
}
