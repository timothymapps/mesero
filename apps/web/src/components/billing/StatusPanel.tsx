import { esPR } from '@mesero/ui/i18n';
import { UNLIMITED_SEATS } from '../../server/billing/plans';
import type { RestaurantBilling } from './types';

const TIMEZONE = 'America/Puerto_Rico';

const renewalFormatter = new Intl.DateTimeFormat('es-PR', {
  dateStyle: 'long',
  timeZone: TIMEZONE,
});

export function formatRenewal(date: Date): string {
  return renewalFormatter.format(date);
}

export function statusLabel(status: string): string {
  return (esPR.billing.statuses as Record<string, string>)[status] ?? status;
}

export function StatusPanel({ restaurant }: { restaurant: RestaurantBilling }) {
  const planName = restaurant.tier ? esPR.billing.tierNames[restaurant.tier] : esPR.billing.status.noPlan;
  const limit =
    restaurant.seatLimit === null
      ? null
      : restaurant.seatLimit >= UNLIMITED_SEATS
        ? esPR.billing.status.unlimited
        : String(restaurant.seatLimit);

  return (
    <section aria-labelledby={`billing-${restaurant.id}`} className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-5">
      <h2 id={`billing-${restaurant.id}`} className="text-base font-semibold text-gray-900">
        {restaurant.name}
      </h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-gray-500">{esPR.billing.status.plan}</dt>
          <dd className="text-gray-900">{planName}</dd>
        </div>
        <div>
          <dt className="text-gray-500">{esPR.billing.status.state}</dt>
          <dd className="text-gray-900">{restaurant.status ? statusLabel(restaurant.status) : esPR.billing.status.noPlan}</dd>
        </div>
        <div>
          <dt className="text-gray-500">{esPR.billing.status.renewal}</dt>
          <dd className="text-gray-900">
            {restaurant.currentPeriodEnd ? formatRenewal(restaurant.currentPeriodEnd) : esPR.billing.status.noRenewal}
          </dd>
        </div>
        <div>
          <dt className="text-gray-500">{esPR.billing.status.seats}</dt>
          <dd className="text-gray-900">
            {limit === null
              ? String(restaurant.seatsUsed)
              : esPR.billing.status.seatsValue(restaurant.seatsUsed, limit)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
