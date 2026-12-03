'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { GoogleButton } from './GoogleButton';
import { PhoneSignInForm } from './PhoneSignInForm';
import { TermsConsent } from './TermsConsent';

type SignInPanelProps = {
  /** Destination after sign-in. Already sanitised by the login page. */
  next: string;
};

/**
 * Sign-in options gated by the terms consent box (T212): Google and the send-code button stay
 * disabled until the user ticks the box.
 */
export function SignInPanel({ next }: SignInPanelProps) {
  const [accepted, setAccepted] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <TermsConsent checked={accepted} onChange={setAccepted} />
        {accepted ? null : <p className="text-xs text-gray-600">{esPR.legal.consent.helper}</p>}
      </div>

      <GoogleButton next={next} disabled={!accepted} />

      <div className="flex items-center gap-3 text-xs uppercase text-gray-500" aria-hidden="true">
        <span className="h-px flex-1 bg-gray-200" />
        {esPR.auth.or}
        <span className="h-px flex-1 bg-gray-200" />
      </div>

      <section aria-labelledby="phone-sign-in-title" className="flex flex-col gap-3">
        <h2 id="phone-sign-in-title" className="sr-only">
          {esPR.auth.phone.sectionTitle}
        </h2>
        <PhoneSignInForm next={next} disabled={!accepted} />
      </section>
    </div>
  );
}
