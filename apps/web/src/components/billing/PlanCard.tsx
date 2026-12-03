import { esPR } from '@mesero/ui/i18n';
import type { PlanDisplay } from '../../config/plans';
import { ChoosePlanButton } from './ChoosePlanButton';

type PlanCardProps = {
  plan: PlanDisplay;
  /** When false (subscriptions are off) the card is informational only: no button is rendered. */
  showAction: boolean;
  restaurantId?: string;
};

export function PlanCard({ plan, showAction, restaurantId }: PlanCardProps) {
  return (
    <article className="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white p-5">
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold text-gray-900">{esPR.billing.tierNames[plan.nameKey]}</h3>
        <p className="text-lg font-semibold text-gray-900">
          {plan.priceMonthlyDisplay ?? esPR.billing.priceTbd}
        </p>
        <p className="text-sm text-gray-600">{esPR.billing.seats[plan.seatsLabelKey]}</p>
      </header>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-gray-700">
        {plan.featureKeys.map((key) => (
          <li key={key}>{esPR.billing.features[key]}</li>
        ))}
      </ul>
      {showAction && restaurantId ? <ChoosePlanButton restaurantId={restaurantId} tier={plan.tier} /> : null}
    </article>
  );
}
