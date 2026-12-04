// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInPanel } from './SignInPanel';
import { DESTINATION_STORAGE_KEY } from './destination';

const mocks = vi.hoisted(() => ({ social: vi.fn() }));

vi.mock('lib/auth/client', () => ({
  authClient: {
    signIn: { social: mocks.social },
    phoneNumber: { sendOtp: vi.fn(), verify: vi.fn() },
  },
}));

const CONSENT = 'Acepto los Términos de servicio y la Política de privacidad';

async function acceptAndSignIn(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('checkbox', { name: CONSENT }));
  await user.click(screen.getByRole('button', { name: 'Continuar con Google' }));
}

describe('sign-in destination hint (T1202)', () => {
  beforeEach(() => {
    mocks.social.mockReset();
    mocks.social.mockResolvedValue({ data: null, error: null });
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    document.cookie = 'mesero_terms_consent=; Path=/; Max-Age=0';
  });

  it('with no choice, Google returns to the page default (today\'s behaviour)', async () => {
    const user = userEvent.setup();
    render(<SignInPanel next="/" />);
    expect(screen.getByRole('radio', { name: 'Busco turnos' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Tengo un restaurante' })).toHaveAttribute('aria-checked', 'false');

    await acceptAndSignIn(user);
    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/' });
  });

  it('"Busco turnos" sends the browser to /gigs and is stored in sessionStorage only', async () => {
    const user = userEvent.setup();
    render(<SignInPanel next="/" />);

    await user.click(screen.getByRole('radio', { name: 'Busco turnos' }));
    expect(sessionStorage.getItem(DESTINATION_STORAGE_KEY)).toBe('gigs');

    await acceptAndSignIn(user);
    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/gigs' });
  });

  it('"Tengo un restaurante" sends the browser to /restaurants', async () => {
    const user = userEvent.setup();
    render(<SignInPanel next="/" />);

    await user.click(screen.getByRole('radio', { name: 'Tengo un restaurante' }));
    await acceptAndSignIn(user);
    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/restaurants' });
  });

  it('restores a stored choice on mount', async () => {
    sessionStorage.setItem(DESTINATION_STORAGE_KEY, 'restaurants');
    render(<SignInPanel next="/" />);
    expect(await screen.findByRole('radio', { name: 'Tengo un restaurante' })).toHaveAttribute('aria-checked', 'true');
  });

  it('ignores a corrupt stored value', async () => {
    sessionStorage.setItem(DESTINATION_STORAGE_KEY, 'https://evil.example');
    const user = userEvent.setup();
    render(<SignInPanel next="/" />);
    expect(screen.getByRole('radio', { name: 'Busco turnos' })).toHaveAttribute('aria-checked', 'false');
    await acceptAndSignIn(user);
    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/' });
  });

  it('an explicit ?next= wins over a stored hint, and the choice is not shown', async () => {
    sessionStorage.setItem(DESTINATION_STORAGE_KEY, 'restaurants');
    const user = userEvent.setup();
    render(<SignInPanel next="/me/shifts" explicitNext="/me/shifts" />);

    expect(screen.queryByRole('radiogroup')).toBeNull();
    await acceptAndSignIn(user);
    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/me/shifts' });
  });
});
