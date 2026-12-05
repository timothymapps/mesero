'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { createOfferAction } from './owner-actions';
import { resultMessage } from './messages';

export interface OpenPostingOption {
  id: string;
  label: string;
}

/** "Ofrecer turno" on a worker card: pick one of the restaurant's open postings and offer it. */
export function OfferWorkerControl({
  restaurantId,
  workerUserId,
  postings,
}: {
  restaurantId: string;
  workerUserId: string;
  postings: OpenPostingOption[];
}) {
  const [state, dispatch, pending] = useActionState(createOfferAction, null);
  const copy = esPR.offers.offerForm;
  const message = resultMessage(state);
  return (
    <form action={dispatch} className="flex flex-col gap-2 border-t border-divider pt-3">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <input type="hidden" name="workerUserId" value={workerUserId} />
      <h3 className="text-sm font-semibold text-foreground">{copy.label}</h3>
      {postings.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.noPostings}</p>
      ) : (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {copy.select}
            <select name="postingId" required className={controlClasses} defaultValue={postings[0]?.id}>
              {postings.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? copy.pending : copy.submit}
          </Button>
        </>
      )}
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className={state && !state.ok ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
          {message}
        </p>
      ) : null}
    </form>
  );
}
