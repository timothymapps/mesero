// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { maskPhone } from 'lib/auth/phone';
import { PhoneSignInForm } from './PhoneSignInForm';

const mocks = vi.hoisted(() => ({ sendOtp: vi.fn(), verify: vi.fn() }));

vi.mock('lib/auth/client', () => ({
  authClient: { phoneNumber: { sendOtp: mocks.sendOtp, verify: mocks.verify } },
}));

const PR_E164 = '+17875550100';

async function submitPhone(value: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Número de teléfono'), value);
  await user.click(screen.getByRole('button', { name: 'Enviar código' }));
}

describe('PhoneSignInForm', () => {
  beforeEach(() => {
    mocks.sendOtp.mockReset();
    mocks.verify.mockReset();
    mocks.sendOtp.mockResolvedValue({ data: { status: true }, error: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('rejects a Canadian number without calling sendOtp', async () => {
    render(<PhoneSignInForm next="/" />);

    await submitPhone('+1 416 555 0100');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ingresa un número válido de Puerto Rico o EE. UU. (+1).',
    );
    expect(mocks.sendOtp).not.toHaveBeenCalled();
  });

  it('sends the normalized E.164 number for a Puerto Rico number', async () => {
    render(<PhoneSignInForm next="/" />);

    await submitPhone('787-555-0100');

    expect(mocks.sendOtp).toHaveBeenCalledWith({ phoneNumber: PR_E164 });
  });

  it('shows the code step with a masked number and a resend countdown', async () => {
    render(<PhoneSignInForm next="/" />);

    await submitPhone('787-555-0100');

    expect(await screen.findByText(`Enviamos un código a ${maskPhone(PR_E164)}`)).toBeInTheDocument();
    expect(screen.getByLabelText('Código de 6 dígitos')).toHaveAttribute('autocomplete', 'one-time-code');
    expect(screen.getByRole('button', { name: 'Reenviar código en 60 s' })).toBeDisabled();
  });

  it('verifies the code against the normalized number', async () => {
    mocks.verify.mockResolvedValue({ data: { status: true }, error: null });
    render(<PhoneSignInForm next="/" />);
    await submitPhone('787-555-0100');

    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Código de 6 dígitos'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verificar' }));

    expect(mocks.verify).toHaveBeenCalledWith({ phoneNumber: PR_E164, code: '123456' });
  });

  it('shows the invalid-code message when verification fails', async () => {
    mocks.verify.mockResolvedValue({ data: null, error: { status: 400, code: 'INVALID_OTP' } });
    render(<PhoneSignInForm next="/" />);
    await submitPhone('787-555-0100');

    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Código de 6 dígitos'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verificar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Código incorrecto o vencido.');
  });

  it('shows the rate-limit message on HTTP 429 when sending a code', async () => {
    mocks.sendOtp.mockResolvedValue({ data: null, error: { status: 429, message: 'Too many requests' } });
    render(<PhoneSignInForm next="/" />);

    await submitPhone('787-555-0100');

    expect(await screen.findByRole('alert')).toHaveTextContent('Demasiados intentos. Intenta más tarde.');
    expect(screen.queryByLabelText('Código de 6 dígitos')).not.toBeInTheDocument();
  });

  it('returns to the phone step when the user changes the number', async () => {
    render(<PhoneSignInForm next="/" />);
    await submitPhone('787-555-0100');

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cambiar número' }));

    expect(screen.getByLabelText('Número de teléfono')).toBeInTheDocument();
  });
});
