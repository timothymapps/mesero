'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { addCommonPositionsAction } from './actions';
import { positionResultMessage } from './messages';

const T = esPR.owner.positions;

/** One click adds Mesero/a, Bartender, Cocinero/a and Anfitrión/a where they are missing. Safe to click twice. */
export function AddCommonPositionsButton({ restaurantId }: { restaurantId: string }) {
  const [state, dispatch, pending] = useActionState(addCommonPositionsAction, null);
  const message = positionResultMessage(state);
  const failed = state !== null && !state.ok;

  return (
    <form action={dispatch} className="flex flex-col gap-1">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-60"
      >
        {pending ? T.addCommonPending : T.addCommon}
      </button>
      {message ? (
        <p role={failed ? 'alert' : 'status'} className={failed ? 'text-sm text-red-800' : 'text-sm text-gray-800'}>
          {message}
        </p>
      ) : null}
    </form>
  );
}
