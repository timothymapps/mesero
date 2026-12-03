'use client';

import type { ChangeEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { clearConsentCookie, consentCookie } from 'constants/legal';

type TermsConsentProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/**
 * Controlled consent box (T212). Ticking sets the short-lived consent cookie that the server gate
 * (lib/terms.ts) records on the next request; unticking withdraws it.
 */
export function TermsConsent({ checked, onChange }: TermsConsentProps) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.currentTarget.checked;
    document.cookie = next ? consentCookie() : clearConsentCookie();
    onChange(next);
  }

  return (
    <label className="flex items-start gap-3 text-sm text-gray-700">
      <input
        type="checkbox"
        checked={checked}
        onChange={handleChange}
        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-gray-900 focus:ring-2 focus:ring-gray-900"
      />
      <span>
        {esPR.legal.consent.labelStart}
        <a
          href="/terminos"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-gray-900 underline underline-offset-2"
        >
          {esPR.legal.consent.terms}
        </a>
        {esPR.legal.consent.labelMiddle}
        <a
          href="/privacidad"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-gray-900 underline underline-offset-2"
        >
          {esPR.legal.consent.privacy}
        </a>
      </span>
    </label>
  );
}
