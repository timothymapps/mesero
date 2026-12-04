'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { addCommonPositionsAction } from './actions';
import { positionResultMessage } from './messages';

const T = esPR.owner.positions;

/** One click adds Mesero/a, Bartender, Cocinero/a and Anfitrión/a where they are missing. Safe to click twice. */
export function AddCommonPositionsButton({ restaurantId, emphasized = false }: { restaurantId: string; emphasized?: boolean }) {
  const [state, dispatch, pending] = useActionState(addCommonPositionsAction, null);
  const message = positionResultMessage(state);
  const failed = state !== null && !state.ok;
  // Right after creating a restaurant (`?nuevo=1`) this is the one thing to do, so it gets the primary style.
  const style = emphasized ? 'bg-gray-900 text-white hover:bg-gray-800' : 'border border-gray-300 text-gray-900 hover:bg-gray-50';

  return (
    <form action={dispatch} className="flex flex-col gap-1">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <button
        type="submit"
        data-emphasized={emphasized ? 'true' : undefined}
        disabled={pending}
        className={`self-start rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60 ${style}`}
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
