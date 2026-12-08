// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ myPreferences: vi.fn(), myInbox: vi.fn(), markInboxSeenAction: vi.fn() }));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1', name: 'Ana R' })) }));
vi.mock('server-only', () => ({}));
vi.mock('../../../../server/clients', async () => {
  const http = await import('../../../../server/clients/http');
  return {
    notifications: () => ({ myPreferences: m.myPreferences, myInbox: m.myInbox }),
    workerContext: (userId: string) => ({ userId, scopes: [] }),
    ServiceError: http.ServiceError,
    ServiceUnavailableError: http.ServiceUnavailableError,
  };
});
vi.mock('components/notifications/actions', () => ({
  savePreferencesAction: vi.fn(),
  subscribePushAction: vi.fn(),
  unsubscribePushAction: vi.fn(),
  markInboxSeenAction: m.markInboxSeenAction,
}));

import { ServiceUnavailableError } from '../../../../server/clients/http';
import NotificationsPage from './page';

const PREFS = { channels: { PUSH: true, SMS: true, EMAIL: true }, quietHours: null, smsOptedOut: false };
const item = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `d${n}`,
  eventId: `e${n}`,
  template: 'shift.assigned',
  title: `Aviso ${n}`,
  body: `Cuerpo del aviso ${n}`,
  url: '/me/shifts',
  createdAt: `2026-12-0${n}T16:00:00.000Z`,
  unread: false,
  ...extra,
});
const EMPTY = { items: [], nextCursor: null, unreadCount: 0 };

describe('/me/notifications page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.myPreferences.mockResolvedValue(PREFS);
    m.myInbox.mockResolvedValue(EMPTY);
    m.markInboxSeenAction.mockResolvedValue({ ok: true });
  });
  afterEach(() => cleanup());

  it('renders the preferences when the service answers', async () => {
    render(await NotificationsPage());
    expect(screen.getByRole('heading', { name: 'Notificaciones' })).toBeInTheDocument();
    expect(screen.getByLabelText('Mensajes de texto (SMS)')).toBeChecked();
  });

  it('a service outage shows friendly messages instead of crashing; the opt-in still renders', async () => {
    m.myPreferences.mockRejectedValue(new ServiceUnavailableError('notifications', 'connect ECONNREFUSED 10.0.0.5:4006'));
    m.myInbox.mockRejectedValue(new ServiceUnavailableError('notifications', 'connect ECONNREFUSED 10.0.0.5:4006'));
    render(await NotificationsPage());
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent);
    expect(alerts).toEqual([
      'No pudimos cargar tus avisos. Intenta de nuevo más tarde.',
      'No pudimos cargar tus preferencias de notificaciones. Intenta de nuevo más tarde.',
    ]);
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
    expect(screen.getByText('Este navegador no admite notificaciones en el dispositivo.')).toBeInTheDocument();
  });

  it('T1822 empty state, above the preferences; nothing to mark seen', async () => {
    render(await NotificationsPage());
    const list = screen.getByRole('region', { name: 'Avisos recientes' });
    expect(list).toHaveTextContent('Todavía no tienes avisos.');
    expect(list.compareDocumentPosition(screen.getByLabelText('Mensajes de texto (SMS)')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(m.myInbox).toHaveBeenCalledWith({ userId: 'u1', scopes: [] }, { limit: 20 });
    expect(m.markInboxSeenAction).not.toHaveBeenCalled();
  });

  it('T1822 lists entries newest first with their links, marks unread ones "Nuevo" and then marks the list seen', async () => {
    m.myInbox.mockResolvedValue({
      items: [
        item(3, { unread: true, title: 'Tienes un turno nuevo' }),
        item(2, { url: 'https://evil.example/phish', title: 'Externo' }),
        item(1, { url: null, title: 'Sin enlace' }),
      ],
      nextCursor: 'abc+/=',
      unreadCount: 1,
    });
    render(await NotificationsPage());
    const list = screen.getByRole('region', { name: 'Avisos recientes' });
    const entries = within(list).getAllByRole('listitem');
    expect(entries.map((e) => e.getAttribute('data-unread'))).toEqual(['true', null, null]);
    expect(entries[0]).toHaveTextContent('Nuevo');
    expect(entries[0]).toHaveTextContent('Cuerpo del aviso 3');
    expect(within(entries[0]!).getByRole('link', { name: 'Tienes un turno nuevo' })).toHaveAttribute('href', '/me/shifts');
    // Only same-origin paths become links.
    expect(within(entries[1]!).queryByRole('link')).toBeNull();
    expect(within(entries[2]!).queryByRole('link')).toBeNull();
    expect(within(list).getByRole('link', { name: 'Ver avisos anteriores' })).toHaveAttribute(
      'href',
      `/me/notifications?cursor=${encodeURIComponent('abc+/=')}`,
    );
    await waitFor(() => expect(m.markInboxSeenAction).toHaveBeenCalledWith('2026-12-03T16:00:00.000Z'));
  });

  it('T1822 an older page passes the cursor, links back to the newest and does not mark anything seen', async () => {
    m.myInbox.mockResolvedValue({ items: [item(1, { unread: true })], nextCursor: null, unreadCount: 1 });
    render(await NotificationsPage({ searchParams: Promise.resolve({ cursor: 'c1' }) }));
    expect(m.myInbox).toHaveBeenCalledWith({ userId: 'u1', scopes: [] }, { limit: 20, cursor: 'c1' });
    expect(screen.getByRole('link', { name: 'Volver a los más recientes' })).toHaveAttribute('href', '/me/notifications');
    expect(screen.queryByRole('link', { name: 'Ver avisos anteriores' })).toBeNull();
    expect(m.markInboxSeenAction).not.toHaveBeenCalled();
  });
});
