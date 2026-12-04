'use client';

import { useActionState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { startOnboardingAction } from './actions';

/** Starts (or continues) the Stripe onboarding. A successful start leaves the page for Stripe. */
export function PayoutSetupButton({ label }: { label: string }) {
  const [state, dispatch, pending] = useActionState(startOnboardingAction, null);
  return (
    <form action={dispatch} className="flex flex-col gap-2">
      <button
        type="submit"
        disabled={pending}
        className="inline-flex self-start rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
      >
        {pending ? esPR.payouts.starting : label}
      </button>
      {state && !state.ok ? (
        <p role="alert" className="text-sm text-red-700">
          {esPR.payouts.startUnavailable}
        </p>
      ) : null}
    </form>
  );
}
