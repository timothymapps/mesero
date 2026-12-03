'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { TERMS_VERSION } from 'constants/legal';
import { TermsConsent } from 'components/auth/TermsConsent';
import { acceptTermsAction, type AcceptTermsResult } from '../../actions/terms';

type ErrorCode = AcceptTermsResult['code'] | 'GENERIC';

type AcceptTermsFormProps = {
  /** Raw `?next=` value, passed through unchanged; the action sanitises it. */
  next?: string;
};

/** Next.js signals navigation by throwing; such errors must reach the framework untouched. */
function isNextRedirect(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof error.digest === 'string' &&
    error.digest.startsWith('NEXT_REDIRECT')
  );
}

export function AcceptTermsForm({ next }: AcceptTermsFormProps) {
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorCode, setErrorCode] = useState<ErrorCode | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accepted || pending) return;
    setPending(true);
    setErrorCode(null);
    try {
      // On success the action redirects, so this promise does not resolve with a result.
      const result = await acceptTermsAction({ accepted: true, version: TERMS_VERSION, next });
      if (result) {
        setErrorCode(result.code);
        setPending(false);
      }
    } catch (error) {
      if (isNextRedirect(error)) throw error;
      setErrorCode('GENERIC');
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <TermsConsent checked={accepted} onChange={setAccepted} />
        {accepted ? null : <p className="text-xs text-gray-600">{esPR.legal.consent.helper}</p>}
      </div>

      <button
        type="submit"
        disabled={!accepted || pending}
        aria-busy={pending}
        className="flex w-full items-center justify-center rounded-md bg-gray-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? esPR.legal.accept.pending : esPR.legal.accept.cta}
      </button>

      {errorCode ? (
        <div role="alert" className="flex flex-col gap-1 text-sm text-red-600">
          <p>{messageFor(errorCode)}</p>
          {errorCode === 'UNAUTHENTICATED' ? (
            <Link href="/login" className="font-medium underline underline-offset-2">
              {esPR.legal.accept.signInLink}
            </Link>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

function messageFor(code: ErrorCode): string {
  switch (code) {
    case 'STALE_VERSION':
      return esPR.legal.accept.errors.stale;
    case 'UNAUTHENTICATED':
      return esPR.legal.accept.errors.unauthenticated;
    case 'NOT_ACCEPTED':
      return esPR.legal.consent.helper;
    case 'GENERIC':
      return esPR.legal.accept.errors.generic;
  }
}
