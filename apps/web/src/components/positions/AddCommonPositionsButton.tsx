'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { addCommonPositionsAction } from './actions';
import { positionResultMessage } from './messages';

const T = esPR.owner.positions;

/** One click adds Mesero/a, Bartender, Cocinero/a and Anfitrión/a where they are missing. Safe to click twice. */
export function AddCommonPositionsButton({ restaurantId, emphasized = false }: { restaurantId: string; emphasized?: boolean }) {
  const [state, dispatch, pending] = useActionState(addCommonPositionsAction, null);
  const message = positionResultMessage(state);
  const failed = state !== null && !state.ok;
  // Right after creating a restaurant (`?nuevo=1`) this is the one thing to do, so it gets the primary style.

  return (
    <form action={dispatch} className="flex flex-col gap-1">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <Button
        type="submit"
        variant={emphasized ? 'default' : 'outline'}
        data-emphasized={emphasized ? 'true' : undefined}
        disabled={pending}
        className="self-start"
      >
        {pending ? T.addCommonPending : T.addCommon}
      </Button>
      {message ? (
        <p role={failed ? 'alert' : 'status'} className={failed ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
          {message}
        </p>
      ) : null}
    </form>
  );
}
