'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { applyToPostingAction } from './worker-actions';
import { applyErrorMessage, isPayoutsNotEnabled, resultMessage } from './messages';

/**
 * "Aplicar" on a gig for a signed-in worker. A missing profile (UNPROCESSABLE) links to the profile form;
 * payouts not set up (PAYOUTS_NOT_ENABLED) links to Pagos.
 */
export function ApplyButton({ postingId, busy = false }: { postingId: string; busy?: boolean }) {
  const [state, dispatch, pending] = useActionState(applyToPostingAction, null);
  const copy = esPR.offers.apply;
  const message = resultMessage(state);
  const needsProfile = state !== null && !state.ok && state.code === 'UNPROCESSABLE';
  const needsPayouts = isPayoutsNotEnabled(state);
  return (
    <form action={dispatch} className="flex flex-col gap-2">
      <input type="hidden" name="postingId" value={postingId} />
      <Button type="submit" disabled={pending || busy || state?.ok === true} className="self-start">
        {pending ? copy.pending : copy.submit}
      </Button>
      {busy ? (
        <p role="status" className="text-sm font-medium text-destructive">
          {applyErrorMessage('WORKER_BUSY')}
        </p>
      ) : null}
      {message ? (
        <p role={state && !state.ok ? 'alert' : 'status'} className={state && !state.ok ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
          {message}
        </p>
      ) : null}
      {needsProfile ? (
        <Link href="/me/profile" className="text-sm font-semibold text-primary underline underline-offset-4">
          {copy.createProfile}
        </Link>
      ) : null}
      {needsPayouts ? (
        <Link href="/me/payouts" className="text-sm font-semibold text-primary underline underline-offset-4">
          {esPR.payouts.setup}
        </Link>
      ) : null}
    </form>
  );
}
