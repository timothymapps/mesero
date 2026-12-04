'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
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
    <form action={dispatch} className="flex flex-col gap-2 border-t border-gray-100 pt-3">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <input type="hidden" name="workerUserId" value={workerUserId} />
      <h3 className="text-sm font-medium text-gray-900">{copy.label}</h3>
      {postings.length === 0 ? (
        <p className="text-sm text-gray-600">{copy.noPostings}</p>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-sm text-gray-700">
            {copy.select}
            <select name="postingId" required className="rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900" defaultValue={postings[0]?.id}>
              {postings.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={pending}
            className="self-start rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
          >
            {pending ? copy.pending : copy.submit}
          </button>
        </>
      )}
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className="text-sm text-gray-800">
          {message}
        </p>
      ) : null}
    </form>
  );
}
