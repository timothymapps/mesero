// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TERMS_VERSION } from 'constants/legal';
import { AcceptTermsForm } from './AcceptTermsForm';

const mocks = vi.hoisted(() => ({ accept: vi.fn() }));

vi.mock('../../actions/terms', () => ({ acceptTermsAction: mocks.accept }));

const CONSENT = 'Acepto los Términos de servicio y la Política de privacidad';

describe('AcceptTermsForm (T212)', () => {
  beforeEach(() => {
    mocks.accept.mockReset();
  });

  afterEach(() => {
    cleanup();
    document.cookie = 'mesero_terms_consent=; Path=/; Max-Age=0';
  });

  it('calls the action with the current version and next only after ticking', async () => {
    const user = userEvent.setup();
    mocks.accept.mockResolvedValue(undefined);
    render(<AcceptTermsForm next="/restaurants/abc" />);

    const submit = screen.getByRole('button', { name: 'Aceptar y continuar' });
    await user.click(submit);
    expect(mocks.accept).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: CONSENT }));
    await user.click(submit);

    expect(mocks.accept).toHaveBeenCalledTimes(1);
    expect(mocks.accept).toHaveBeenCalledWith({
      accepted: true,
      version: TERMS_VERSION,
      next: '/restaurants/abc',
    });
  });

  it('maps STALE_VERSION to the reload message', async () => {
    const user = userEvent.setup();
    mocks.accept.mockResolvedValue({ ok: false, code: 'STALE_VERSION' });
    render(<AcceptTermsForm />);

    await user.click(screen.getByRole('checkbox', { name: CONSENT }));
    await user.click(screen.getByRole('button', { name: 'Aceptar y continuar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Los términos cambiaron. Recarga la página.',
    );
    expect(screen.getByRole('button', { name: 'Aceptar y continuar' })).toBeEnabled();
  });

  it('links UNAUTHENTICATED users to the login page', async () => {
    const user = userEvent.setup();
    mocks.accept.mockResolvedValue({ ok: false, code: 'UNAUTHENTICATED' });
    render(<AcceptTermsForm />);

    await user.click(screen.getByRole('checkbox', { name: CONSENT }));
    await user.click(screen.getByRole('button', { name: 'Aceptar y continuar' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Tu sesión venció. Inicia sesión de nuevo.');
    expect(alert.querySelector('a')).toHaveAttribute('href', '/login');
  });
});
