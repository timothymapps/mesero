'use client';

import { useEffect, useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { DestinationChoice } from './DestinationChoice';
import { GoogleButton } from './GoogleButton';
import { PhoneSignInForm } from './PhoneSignInForm';
import { TermsConsent } from './TermsConsent';
import { readDestinationHint, resolveDestination, writeDestinationHint, type SignInDestination } from './destination';

type SignInPanelProps = {
  /** Fallback destination after sign-in (`/`). Already sanitised by the login page. */
  next: string;
  /** A safe ?next= from the URL. When present it wins over the destination hint, and the hint is not shown. */
  explicitNext?: string | null;
};

/**
 * Sign-in options gated by the terms consent box (T212): Google and the send-code button stay
 * disabled until the user ticks the box. The destination hint (M12) only changes where the browser goes after sign-in.
 */
export function SignInPanel({ next, explicitNext = null }: SignInPanelProps) {
  const [accepted, setAccepted] = useState(false);
  const [hint, setHint] = useState<SignInDestination | null>(null);

  // Read after mount so the server render and the first client render match.
  useEffect(() => {
    setHint(readDestinationHint());
  }, []);

  const destination = resolveDestination(explicitNext, hint, next);

  function handleHintChange(value: SignInDestination) {
    setHint(value);
    writeDestinationHint(value);
  }

  return (
    <div className="flex flex-col gap-6">
      {explicitNext === null ? <DestinationChoice value={hint} onChange={handleHintChange} /> : null}

      <div className="flex flex-col gap-2">
        <TermsConsent checked={accepted} onChange={setAccepted} />
        {accepted ? null : <p className="text-sm text-muted-foreground">{esPR.legal.consent.helper}</p>}
      </div>

      <GoogleButton next={destination} disabled={!accepted} />

      <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-divider" />
        {esPR.auth.or}
        <span className="h-px flex-1 bg-divider" />
      </div>

      <section aria-labelledby="phone-sign-in-title" className="flex flex-col gap-3">
        <h2 id="phone-sign-in-title" className="sr-only">
          {esPR.auth.phone.sectionTitle}
        </h2>
        <PhoneSignInForm next={destination} disabled={!accepted} />
      </section>
    </div>
  );
}
