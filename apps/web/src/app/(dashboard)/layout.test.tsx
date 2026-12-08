// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import type { NavGroup } from 'components/Layout/nav-groups';
import { INBOX_SEEN_EVENT } from 'components/notifications/inbox';
import DashboardLayout from './layout';

const state = vi.hoisted(() => ({ pathname: '/restaurants', groups: [] as NavGroup[] }));
const navFor = vi.hoisted(() => vi.fn(async (_userId: string) => state.groups));
const unread = vi.hoisted(() => ({ value: false, fn: vi.fn() }));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1' })) }));
vi.mock('lib/terms', () => ({ requireTermsAccepted: vi.fn(async () => undefined) }));
vi.mock('server/nav', () => ({ navFor }));
vi.mock('server/me/unread-notifications', () => ({
  hasUnreadNotifications: unread.fn.mockImplementation(async () => unread.value),
}));
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('components/auth/SignOutButton', () => ({ default: () => <button type="button">Cerrar sesión</button> }));

const general: NavGroup = {
  key: 'general',
  kind: 'general',
  label: null,
  items: [{ href: '/restaurants', label: 'Mis restaurantes', icon: 'Store' }],
};
const restaurantGroup = (id: string, name: string): NavGroup => ({
  key: `restaurant:${id}`,
  kind: 'restaurant',
  label: `Mi restaurante: ${name}`,
  restaurantId: id,
  items: [
    { href: `/schedule/${id}`, label: 'Horario', icon: 'CalendarDays' },
    { href: `/fill-gaps/${id}`, label: 'Cubrir turnos', icon: 'CalendarPlus' },
  ],
});
const work: NavGroup = {
  key: 'work',
  kind: 'work',
  label: 'Mi trabajo',
  items: [
    { href: '/me/shifts', label: 'Mis turnos', icon: 'CalendarCheck' },
    { href: '/for-you', label: 'Trabajos para ti', icon: 'Sparkles' },
  ],
};

async function renderLayout() {
  return render(await DashboardLayout({ children: <p>contenido</p> }));
}

const sidebar = () => screen.getByRole('navigation', { name: 'Navegación principal' });
const linkPairs = (root: HTMLElement) =>
  within(root)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);

describe('DashboardLayout navigation (T1206)', () => {
  beforeEach(() => {
    state.pathname = '/restaurants';
    state.groups = [general, work];
    navFor.mockClear();
    unread.value = false;
  });
  afterEach(() => cleanup());

  it('asks navFor for the signed-in user and renders only the links it returns', async () => {
    await renderLayout();
    expect(navFor).toHaveBeenCalledWith('u1');
    expect(linkPairs(sidebar())).toEqual([
      ['Mis restaurantes', '/restaurants'],
      ['Mis turnos', '/me/shifts'],
      ['Trabajos para ti', '/for-you'],
    ]);
  });

  it('renders group headings ("Mi restaurante: …", "Mi trabajo") for a user who is both', async () => {
    state.groups = [general, restaurantGroup('r1', 'La Placita'), work];
    await renderLayout();
    const nav = sidebar();
    expect(within(nav).getByRole('heading', { name: 'Mi restaurante: La Placita' })).toBeInTheDocument();
    expect(within(nav).getByRole('heading', { name: 'Mi trabajo' })).toBeInTheDocument();
    const placita = within(nav).getByRole('region', { name: 'Mi restaurante: La Placita' });
    expect(linkPairs(placita)).toEqual([
      ['Horario', '/schedule/r1'],
      ['Cubrir turnos', '/fill-gaps/r1'],
    ]);
  });

  it('with several restaurants shows them all, and only the current one when the URL names it', async () => {
    state.groups = [general, restaurantGroup('r1', 'La Placita'), restaurantGroup('r2', 'El Batey')];
    await renderLayout();
    expect(within(sidebar()).getAllByRole('heading').map((h) => h.textContent)).toEqual([
      'Mi restaurante: La Placita',
      'Mi restaurante: El Batey',
    ]);
    cleanup();
    state.pathname = '/schedule/r2';
    await renderLayout();
    expect(within(sidebar()).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Mi restaurante: El Batey']);
    cleanup();
    state.pathname = '/schedule/someone-else';
    await renderLayout();
    expect(within(sidebar()).getAllByRole('heading')).toHaveLength(2);
  });

  it('marks only the longest matching link as current', async () => {
    state.groups = [general, restaurantGroup('r1', 'La Placita'), work];
    state.pathname = '/fill-gaps/r1';
    await renderLayout();
    const nav = sidebar();
    expect(within(nav).getByRole('link', { name: 'Cubrir turnos' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Horario' })).not.toHaveAttribute('aria-current');
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    cleanup();
    state.pathname = '/schedule/r1/gaps'; // Turnos abiertos is part of Horario
    await renderLayout();
    expect(within(sidebar()).getByRole('link', { name: 'Horario' })).toHaveAttribute('aria-current', 'page');
    expect(within(sidebar()).getByRole('link', { name: 'Cubrir turnos' })).not.toHaveAttribute('aria-current');
    cleanup();
    state.pathname = '/me/shifts';
    await renderLayout();
    expect(within(sidebar()).getByRole('link', { name: 'Mis turnos' })).toHaveAttribute('aria-current', 'page');
    expect(within(sidebar()).getByRole('link', { name: 'Mis restaurantes' })).not.toHaveAttribute('aria-current');
  });

  it('has a sign-out button', async () => {
    await renderLayout();
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
  });

  it('mobile menu: the menu button opens the same groups, Escape closes it and returns focus', async () => {
    state.groups = [general, restaurantGroup('r1', 'La Placita'), work];
    await renderLayout();
    const menuButton = screen.getByRole('button', { name: 'Abrir menú' });
    expect(menuButton).toHaveClass('size-11');
    expect(screen.queryByRole('dialog')).toBeNull();

    menuButton.focus();
    fireEvent.click(menuButton);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Mi trabajo' })).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Mis turnos' })).toHaveAttribute('href', '/me/shifts');
    expect(within(dialog).getByRole('link', { name: 'Horario' })).toHaveAttribute('href', '/schedule/r1');
    expect(within(dialog).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(menuButton).toHaveFocus();
  });

  it('T1822: a dot on Notificaciones when there are unread notifications; it goes once the list marks them seen', async () => {
    const withNotifications: NavGroup = {
      ...general,
      items: [...general.items, { href: '/me/notifications', label: 'Notificaciones', icon: 'Bell' }],
    };
    state.groups = [withNotifications];
    await renderLayout();
    expect(unread.fn).toHaveBeenCalledWith('u1');
    expect(within(sidebar()).getByRole('link', { name: 'Notificaciones' }).querySelector('[data-unread-dot]')).toBeNull();
    cleanup();

    unread.value = true;
    await renderLayout();
    const link = within(sidebar()).getByRole('link', { name: /Notificaciones/ });
    expect(link).toHaveTextContent('Tienes avisos nuevos');
    expect(within(sidebar()).getByRole('link', { name: 'Mis restaurantes' }).querySelector('[data-unread-dot]')).toBeNull();
    act(() => {
      window.dispatchEvent(new Event(INBOX_SEEN_EVENT));
    });
    expect(within(sidebar()).getByRole('link', { name: 'Notificaciones' }).querySelector('[data-unread-dot]')).toBeNull();
  });
});
