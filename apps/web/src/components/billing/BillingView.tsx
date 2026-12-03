import { esPR } from '@mesero/ui/i18n';
import { PLANS } from '../../config/plans';
import { PlanCard } from './PlanCard';
import { StatusPanel } from './StatusPanel';
import type { CheckoutBanner, RestaurantBilling } from './types';

type BillingViewProps = {
  subscriptionRequired: boolean;
  checkout: CheckoutBanner;
  /** Only meaningful when subscriptionRequired is true; the page does not load it otherwise. */
  restaurants: RestaurantBilling[];
};

export function BillingView({ subscriptionRequired, checkout, restaurants }: BillingViewProps) {
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.billing.title}</h1>
        <p className="text-sm text-gray-600">{esPR.billing.subtitle}</p>
      </header>

      {checkout ? (
        <p role="status" className="rounded-md border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900">
          {esPR.billing.checkout[checkout]}
        </p>
      ) : null}

      {subscriptionRequired ? (
        <>
          {restaurants.length === 0 ? (
            <p className="text-sm text-gray-600">{esPR.billing.empty}</p>
          ) : (
            restaurants.map((restaurant) => (
              <div key={restaurant.id} className="flex flex-col gap-4">
                <StatusPanel restaurant={restaurant} />
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {PLANS.map((plan) => (
                    <PlanCard key={plan.tier} plan={plan} showAction restaurantId={restaurant.id} />
                  ))}
                </div>
              </div>
            ))
          )}
        </>
      ) : (
        <>
          <section className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-5">
            <h2 className="text-base font-semibold text-gray-900">{esPR.billing.freeBadge}</h2>
            <p className="text-sm text-gray-600">{esPR.billing.freeBody}</p>
          </section>
          <h2 className="text-base font-semibold text-gray-900">{esPR.billing.plansTitle}</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {PLANS.map((plan) => (
              <PlanCard key={plan.tier} plan={plan} showAction={false} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
