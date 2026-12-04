// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardLayout from './layout';

const state = vi.hoisted(() => ({ pathname: '/restaurants', subscriptionRequired: false }));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1' })) }));
vi.mock('lib/terms', () => ({ requireTermsAccepted: vi.fn(async () => undefined) }));
vi.mock('lib/env', () => ({ env: () => ({ SUBSCRIPTION_REQUIRED: state.subscriptionRequired }) }));
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('components/auth/SignOutButton', () => ({ default: () => <button type="button">Cerrar sesión</button> }));

async function renderLayout() {
  return render(await DashboardLayout({ children: <p>contenido</p> }));
}

describe('DashboardLayout navigation (T1204)', () => {
  beforeEach(() => {
    state.pathname = '/restaurants';
    state.subscriptionRequired = false;
  });
  afterEach(() => cleanup());

  it('links "Mis turnos" to /me', async () => {
    await renderLayout();
    expect(screen.getByRole('link', { name: 'Mis turnos' })).toHaveAttribute('href', '/me');
  });

  it('links "Mis restaurantes" to /restaurants and shows only existing destinations', async () => {
    await renderLayout();
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Mis restaurantes', '/restaurants'],
      ['Mis turnos', '/me'],
    ]);
  });

  it('shows the billing link only when subscriptions are required', async () => {
    await renderLayout();
    expect(screen.queryByRole('link', { name: 'Facturación' })).toBeNull();
    cleanup();
    state.subscriptionRequired = true;
    await renderLayout();
    expect(screen.getByRole('link', { name: 'Facturación' })).toHaveAttribute('href', '/billing');
  });

  it('marks the current page with aria-current and no other link', async () => {
    state.pathname = '/me/shifts';
    await renderLayout();
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByRole('link', { name: 'Mis turnos' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Mis restaurantes' })).not.toHaveAttribute('aria-current');
  });

  it('has a sign-out button', async () => {
    await renderLayout();
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
  });

  it('mobile menu: the menu button opens the links, Escape closes it and returns focus', async () => {
    await renderLayout();
    const menuButton = screen.getByRole('button', { name: 'Abrir menú' });
    expect(menuButton).toHaveClass('size-11');
    expect(screen.queryByRole('dialog')).toBeNull();

    menuButton.focus();
    fireEvent.click(menuButton);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Mis turnos' })).toHaveAttribute('href', '/me');
    expect(within(dialog).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
    // Focus is trapped inside the dialog while it is open.
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(menuButton).toHaveFocus();
  });
});
