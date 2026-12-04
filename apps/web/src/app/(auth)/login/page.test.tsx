// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('lib/auth/client', () => ({
  authClient: {
    signIn: { social: vi.fn() },
    phoneNumber: { sendOtp: vi.fn(), verify: vi.fn() },
    useSession: () => ({ data: null }),
  },
}));

import AuthLayout from '../layout';
import LoginPage from './page';

async function renderLogin(next?: string) {
  const page = await LoginPage({
    searchParams: Promise.resolve(next === undefined ? {} : { next }),
  });
  return render(<AuthLayout>{page}</AuthLayout>);
}

describe('sign-in page (T1202)', () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it('renders the Fraunces heading, Google, the phone form and the terms checkbox', async () => {
    await renderLogin();
    expect(screen.getByRole('heading', { level: 1, name: 'Iniciar sesión' })).toHaveClass('font-display');
    expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeInTheDocument();
    expect(screen.getByLabelText('Número de teléfono')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar código' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Acepto los Términos de servicio y la Política de privacidad/ })).not.toBeChecked();
  });

  it('has no email or password inputs', async () => {
    const { container } = await renderLogin();
    expect(container.querySelectorAll('input[type="email"], input[type="password"]')).toHaveLength(0);
    expect(screen.queryByLabelText(/correo|contraseña/i)).toBeNull();
  });

  it('renders the decorative illustration hidden from assistive tech, with the 1536 px source', async () => {
    const { container } = await renderLogin();
    const art = container.querySelector('picture img');
    expect(art).toHaveAttribute('alt', '');
    expect(art).toHaveAttribute('src', '/brand/hero-960.webp');
    expect(container.querySelector('picture source[srcset*="hero-1536.webp"]')).not.toBeNull();
    expect(art?.parentElement?.parentElement).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows the "Busco turnos / Tengo un restaurante" choice when no next is given', async () => {
    await renderLogin();
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Busco turnos' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Tengo un restaurante' })).toBeInTheDocument();
  });

  it('hides the choice when an explicit ?next= is present', async () => {
    await renderLogin('/me/shifts');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});
