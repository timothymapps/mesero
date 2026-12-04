'use client';

import { useState } from 'react';
import { authClient } from 'lib/auth/client';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { safeNext } from './safe-next';

type GoogleButtonProps = {
  /** Destination after sign-in. Re-validated here even though the page already sanitises it. */
  next: unknown;
  /** Set while the terms consent box is unticked (T212). */
  disabled?: boolean;
};

export function GoogleButton({ next, disabled = false }: GoogleButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    if (disabled) return;
    setPending(true);
    setError(null);
    try {
      const { error: signInError } = await authClient.signIn.social({
        provider: 'google',
        callbackURL: safeNext(next),
      });
      if (signInError) {
        setError(esPR.auth.errors.google);
        setPending(false);
      }
      // On success the browser is redirected to Google, so the pending state stays on.
    } catch {
      setError(esPR.auth.errors.google);
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        size="lg"
        onClick={handleClick}
        disabled={pending || disabled}
        aria-busy={pending}
        className="w-full"
      >
        {pending ? (
          <>
            <Spinner />
            <span>{esPR.auth.google.pending}</span>
          </>
        ) : (
          <span>{esPR.auth.google.cta}</span>
        )}
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}
