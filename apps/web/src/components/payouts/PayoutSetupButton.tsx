'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { startOnboardingAction } from './actions';

/** Starts (or continues) the Stripe onboarding. A successful start leaves the page for Stripe. */
export function PayoutSetupButton({ label }: { label: string }) {
  const [state, dispatch, pending] = useActionState(startOnboardingAction, null);
  return (
    <form action={dispatch} className="flex flex-col gap-2">
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? esPR.payouts.starting : label}
      </Button>
      {state && !state.ok ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {esPR.payouts.startUnavailable}
        </p>
      ) : null}
    </form>
  );
}
