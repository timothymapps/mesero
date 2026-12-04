'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { applyToPostingAction } from './worker-actions';
import { resultMessage } from './messages';

/** "Aplicar" on a gig for a signed-in worker. A missing profile (UNPROCESSABLE) links to the profile form. */
export function ApplyButton({ postingId }: { postingId: string }) {
  const [state, dispatch, pending] = useActionState(applyToPostingAction, null);
  const copy = esPR.offers.apply;
  const message = resultMessage(state);
  const needsProfile = state !== null && !state.ok && state.code === 'UNPROCESSABLE';
  return (
    <form action={dispatch} className="flex flex-col gap-2">
      <input type="hidden" name="postingId" value={postingId} />
      <button
        type="submit"
        disabled={pending || state?.ok === true}
        className="inline-flex self-start rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
      >
        {pending ? copy.pending : copy.submit}
      </button>
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className="text-sm text-gray-800">
          {message}
        </p>
      ) : null}
      {needsProfile ? (
        <Link href="/me/profile" className="text-sm underline">
          {copy.createProfile}
        </Link>
      ) : null}
    </form>
  );
}
