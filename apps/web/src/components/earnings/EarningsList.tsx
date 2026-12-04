import type { EarningsDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { formatDay, formatMoney } from 'components/gigs/format';
import { formatMinutes } from 'components/payments/format';

const T = esPR.earnings;

type EarningsItem = EarningsDto['items'][number];

/** The worker's shifts with rate, hours, pay and status. Totals only count pay that has been paid out. */
export function EarningsList({ items }: { items: EarningsItem[] }) {
  if (items.length === 0) return <p className="text-sm text-gray-600">{T.empty}</p>;
  const totalPaid = items.reduce((sum, item) => (item.paidAt !== null && item.payCents !== null ? sum + item.payCents : sum), 0);

  return (
    <div className="flex flex-col gap-3">
      <ul className="grid gap-3">
        {items.map((item) => (
          <li key={item.matchId} className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4">
            <p className="text-sm font-semibold text-gray-900">{item.restaurantName}</p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-gray-800 sm:max-w-md">
              <dt className="text-gray-600">{T.shift}</dt>
              <dd>{formatDay(item.shiftEndAt)}</dd>
              <dt className="text-gray-600">{T.rate}</dt>
              <dd>{`${formatMoney(item.hourlyRateCents)} ${esPR.common.perHour}`}</dd>
              <dt className="text-gray-600">{T.hours}</dt>
              <dd>{formatMinutes(item.minutes)}</dd>
              <dt className="text-gray-600">{T.pay}</dt>
              <dd>{item.payCents === null ? T.notConfirmed : formatMoney(item.payCents)}</dd>
              <dt className="text-gray-600">{T.status}</dt>
              <dd>{payoutLabel(item)}</dd>
            </dl>
            {item.paidAt !== null ? (
              <p className="text-xs text-gray-700">{`${T.paidOn} ${formatDay(item.paidAt)}`}</p>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-sm font-medium text-gray-900">{`${T.totalPaid}: ${formatMoney(totalPaid)}`}</p>
    </div>
  );
}

/**
 * The worker's view of a payment is their payout. The restaurant's charge status (e.g. FAILED) is not shown: under the
 * failed-charge policy the worker is paid anyway (docs/payments.md §2).
 */
export function payoutLabel(item: EarningsItem): string {
  if (item.paidAt !== null) return T.payout.paid;
  if (item.status === 'CANCELLED') return T.payout.cancelled;
  if (item.payCents === null) return T.payout.unconfirmed;
  return T.payout.processing;
}
