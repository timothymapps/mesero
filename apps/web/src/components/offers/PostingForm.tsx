'use client';

import { useActionState, useEffect, useState, startTransition, type FormEvent } from 'react';
import { POSITION_LABELS, PositionCode, TipPolicy } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { createPostingAction } from './owner-actions';
import { resultMessage } from './messages';

const T = esPR.offers.owner;
const F = T.fields;
const fieldClass = 'rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900';
const POSITIONS = PositionCode.options;

/** A fresh idempotency key. Generated after mount so the server HTML and the first client render never disagree. */
function newKey(): string {
  return crypto.randomUUID();
}

/** "Publicar turno". One key per attempt: a double submit or a retry after an error sends the same key. */
export function PostingForm({ restaurantId }: { restaurantId: string }) {
  const [state, dispatch, pending] = useActionState(createPostingAction, null);
  const [key, setKey] = useState('');
  const [formId, setFormId] = useState(0);

  useEffect(() => {
    setKey(newKey());
  }, []);

  // A posted shift clears the form and gets a new key for the next one.
  useEffect(() => {
    if (state?.ok) {
      setKey(newKey());
      setFormId((n) => n + 1);
    }
  }, [state]);

  const message = resultMessage(state);
  const failed = state !== null && !state.ok;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  }

  return (
    <section aria-labelledby="posting-form-title" className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4">
      <h2 id="posting-form-title" className="text-base font-semibold text-gray-900">
        {T.postTitle}
      </h2>
      <form key={formId} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="restaurantId" value={restaurantId} />
        <input type="hidden" name="idempotencyKey" value={key} />

        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {F.position}
          <select name="positionCode" required className={fieldClass} defaultValue="SERVER">
            {POSITIONS.map((code) => (
              <option key={code} value={code}>
                {POSITION_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {F.date}
          <input type="date" name="date" required className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {F.start}
          <input type="time" name="startTime" required className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {F.end}
          <input type="time" name="endTime" required className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {F.rate}
          <input type="text" inputMode="decimal" name="rate" required placeholder="15.00" className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {F.tipPolicy}
          <select name="tipPolicy" className={fieldClass} defaultValue="">
            <option value="">{F.tipDefault}</option>
            {TipPolicy.options.map((policy) => (
              <option key={policy} value={policy}>
                {esPR.gigs.tipPolicy[policy]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-gray-700 sm:col-span-2">
          {F.note}
          <input type="text" name="note" maxLength={500} className={fieldClass} />
        </label>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={pending || key === ''}
            className="inline-flex rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
          >
            {pending ? T.postPending : T.postSubmit}
          </button>
        </div>
      </form>
      {message ? (
        <p role={failed ? 'alert' : 'status'} className={failed ? 'text-sm text-red-800' : 'text-sm text-green-800'}>
          {message}
        </p>
      ) : null}
    </section>
  );
}
