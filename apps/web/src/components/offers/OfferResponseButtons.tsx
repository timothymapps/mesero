'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { respondToApplicationAction } from './owner-actions';
import { respondToOfferAction } from './worker-actions';
import { resultMessage } from './messages';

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
        <button
          type="submit"
          name="action"
          value="ACCEPT"
          disabled={pending}
          className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
        >
          {copy.accept}
        </button>
        <button
          type="submit"
          name="action"
          value="DECLINE"
          disabled={pending}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-60"
        >
          {copy.decline}
        </button>
      </div>
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className="text-sm text-gray-800">
          {message}
        </p>
      ) : null}
    </form>
  );
}

