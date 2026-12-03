// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TERMS_CONSENT_COOKIE } from 'constants/legal';
import { TermsConsent } from './TermsConsent';

function Controlled() {
  const [checked, setChecked] = useState(false);
  return <TermsConsent checked={checked} onChange={setChecked} />;
}

describe('TermsConsent cookie (T212)', () => {
  afterEach(() => {
    cleanup();
    document.cookie = `${TERMS_CONSENT_COOKIE}=; Path=/; Max-Age=0`;
  });

  it('sets the consent cookie when ticked and clears it when unticked', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const box = screen.getByRole('checkbox', {
      name: 'Acepto los Términos de servicio y la Política de privacidad',
    });

    await user.click(box);
    expect(document.cookie).toContain(`${TERMS_CONSENT_COOKIE}=`);
    expect(box).toBeChecked();

    await user.click(box);
    expect(document.cookie).not.toContain(`${TERMS_CONSENT_COOKIE}=`);
    expect(box).not.toBeChecked();
  });

  it('opens the terms and privacy links in a new tab without opener access', () => {
    render(<Controlled />);

    const terms = screen.getByRole('link', { name: 'Términos de servicio' });
    const privacy = screen.getByRole('link', { name: 'Política de privacidad' });
    expect(terms).toHaveAttribute('href', '/terminos');
    expect(privacy).toHaveAttribute('href', '/privacidad');
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });
});
