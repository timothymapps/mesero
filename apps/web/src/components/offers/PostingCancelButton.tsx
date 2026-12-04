'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { cancelPostingAction } from './owner-actions';
import { resultMessage } from './messages';

/** "Cancelar" for an OPEN posting. Marketplace answers CONFLICT once someone is confirmed. */
export function PostingCancelButton({ restaurantId, postingId }: { restaurantId: string; postingId: string }) {
  const [state, dispatch, pending] = useActionState(cancelPostingAction, null);
  const message = resultMessage(state);
  return (
    <form action={dispatch} className="flex flex-col gap-1">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <input type="hidden" name="postingId" value={postingId} />
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md border border-gray-300 px-2.5 py-1 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60"
      >
        {pending ? esPR.offers.owner.cancelPending : esPR.offers.owner.cancel}
      </button>
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className="text-sm text-gray-800">
          {message}
        </p>
      ) : null}
    </form>
  );
}
