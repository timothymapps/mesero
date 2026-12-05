'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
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
      <Button type="submit" variant="destructive" disabled={pending} className="self-start">
        {pending ? esPR.offers.owner.cancelPending : esPR.offers.owner.cancel}
      </Button>
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className={state && !state.ok ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
          {message}
        </p>
      ) : null}
    </form>
  );
}
