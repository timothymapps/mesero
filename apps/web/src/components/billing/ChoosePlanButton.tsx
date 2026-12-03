'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { startCheckout } from '../../actions/billing';
import type { Tier } from '../../server/billing/plans';
import { billingErrorMessage } from './messages';

type ChoosePlanButtonProps = { restaurantId: string; tier: Tier };

/**
 * Starts a Stripe Checkout for the owner's restaurant. The server re-checks ownership and the
 * SUBSCRIPTION_REQUIRED flag; this component only forwards the choice and follows the URL.
 */
export function ChoosePlanButton({ restaurantId, tier }: ChoosePlanButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setError(null);
    try {
      const result = await startCheckout({ restaurantId, tier });
      if (result.ok) {
        // Stay pending: the browser is leaving for Stripe.
        window.location.assign(result.url);
        return;
      }
      setError(billingErrorMessage(result.code));
    } catch {
      setError(esPR.billing.errors.generic);
    }
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="rounded-md bg-gray-900 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60"
      >
        {pending ? esPR.billing.choosing : esPR.billing.choose}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
