// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInPanel } from './SignInPanel';

const mocks = vi.hoisted(() => ({ social: vi.fn(), sendOtp: vi.fn(), verify: vi.fn() }));

vi.mock('lib/auth/client', () => ({
  authClient: {
    signIn: { social: mocks.social },
    phoneNumber: { sendOtp: mocks.sendOtp, verify: mocks.verify },
  },
}));

const CONSENT = 'Acepto los Términos de servicio y la Política de privacidad';

describe('SignInPanel terms gate (T212)', () => {
  beforeEach(() => {
    mocks.social.mockReset();
    mocks.sendOtp.mockReset();
    mocks.verify.mockReset();
    mocks.social.mockResolvedValue({ data: null, error: null });
    mocks.sendOtp.mockResolvedValue({ data: { status: true }, error: null });
  });

  afterEach(() => {
    cleanup();
    document.cookie = 'mesero_terms_consent=; Path=/; Max-Age=0';
  });

  it('keeps Google and send-code disabled until the consent box is ticked', async () => {
    const user = userEvent.setup();
    render(<SignInPanel next="/" />);

    const google = screen.getByRole('button', { name: 'Continuar con Google' });
    const sendCode = screen.getByRole('button', { name: 'Enviar código' });
    expect(google).toBeDisabled();
    expect(sendCode).toBeDisabled();
    expect(screen.getByText('Debes aceptar para continuar.')).toBeInTheDocument();

    // Clicking while disabled must never reach the auth client.
    await user.click(google);
    await user.type(screen.getByLabelText('Número de teléfono'), '787-555-0100');
    await user.click(sendCode);
    expect(mocks.social).not.toHaveBeenCalled();
    expect(mocks.sendOtp).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: CONSENT }));

    expect(google).toBeEnabled();
    expect(sendCode).toBeEnabled();
    expect(screen.queryByText('Debes aceptar para continuar.')).not.toBeInTheDocument();

    await user.click(google);
    expect(mocks.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/' });
  });

  it('re-disables the options when the box is unticked again', async () => {
    const user = userEvent.setup();
    render(<SignInPanel next="/" />);

    await user.click(screen.getByRole('checkbox', { name: CONSENT }));
    await user.click(screen.getByRole('checkbox', { name: CONSENT }));

    expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enviar código' })).toBeDisabled();
  });
});
