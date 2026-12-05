'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { respondToApplicationAction } from './owner-actions';
import { respondToOfferAction } from './worker-actions';
import { isPayoutsNotEnabled, resultMessage } from './messages';

/**
 * Aceptar / Rechazar for the side that answers: the owner for an APPLICATION (APPLIED), the worker for an OFFER (OFFERED).
 * The server action checks the membership or session again; this only chooses the right action.
 */
export function OfferResponseButtons({ variant, offerId, restaurantId }: { variant: 'owner' | 'worker'; offerId: string; restaurantId?: string }) {
  const [state, dispatch, pending] = useActionState(variant === 'owner' ? respondToApplicationAction : respondToOfferAction, null);
  const copy = variant === 'owner' ? esPR.offers.owner : esPR.offers.worker;
  const message = resultMessage(state);
  return (
    <form action={dispatch} className="flex flex-col gap-2">
      <input type="hidden" name="offerId" value={offerId} />
      {restaurantId ? <input type="hidden" name="restaurantId" value={restaurantId} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="action" value="ACCEPT" disabled={pending}>
          {copy.accept}
        </Button>
        <Button type="submit" name="action" value="DECLINE" disabled={pending} variant="outline">
          {copy.decline}
        </Button>
      </div>
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className={state && !state.ok ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
          {message}
        </p>
      ) : null}
      {isPayoutsNotEnabled(state) ? (
        <Link href="/me/payouts" className="text-sm font-semibold text-primary underline underline-offset-4">
          {esPR.payouts.setup}
        </Link>
      ) : null}
    </form>
  );
}
