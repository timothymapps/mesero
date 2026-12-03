// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleButton } from './GoogleButton';

const mocks = vi.hoisted(() => ({ social: vi.fn() }));

vi.mock('lib/auth/client', () => ({
  authClient: { signIn: { social: mocks.social } },
}));

describe('GoogleButton', () => {
  beforeEach(() => {
    mocks.social.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('starts Google sign-in with the safe callback', async () => {
    mocks.social.mockResolvedValue({ data: null, error: null });
    render(<GoogleButton next="/me?x=1" />);

    await userEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));

    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/me?x=1' });
  });

  it('falls back to / when next is an external URL', async () => {
    mocks.social.mockResolvedValue({ data: null, error: null });
    render(<GoogleButton next="https://evil.com" />);

    await userEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));

    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/' });
  });

  it('shows a disabled spinner state while the redirect is pending', async () => {
    mocks.social.mockReturnValue(new Promise(() => {}));
    render(<GoogleButton next="/" />);

    await userEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));

    const button = await screen.findByRole('button', { name: 'Conectando con Google…' });
    expect(button).toBeDisabled();
  });

  it('shows a Spanish error and re-enables the button when sign-in fails', async () => {
    mocks.social.mockResolvedValue({ data: null, error: { message: 'boom', status: 500 } });
    render(<GoogleButton next="/" />);

    await userEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos iniciar sesión con Google. Intenta de nuevo.',
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeEnabled());
  });
});
