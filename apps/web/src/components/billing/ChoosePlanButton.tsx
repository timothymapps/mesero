'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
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
      <Button type="button" onClick={onClick} disabled={pending} className="self-start">
        {pending ? esPR.billing.choosing : esPR.billing.choose}
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
