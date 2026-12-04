// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ myPreferences: vi.fn() }));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1', name: 'Ana R' })) }));
vi.mock('server-only', () => ({}));
vi.mock('../../../../server/clients', async () => {
  const http = await import('../../../../server/clients/http');
  return {
    notifications: () => ({ myPreferences: m.myPreferences }),
    workerContext: (userId: string) => ({ userId, scopes: [] }),
    ServiceError: http.ServiceError,
    ServiceUnavailableError: http.ServiceUnavailableError,
  };
});
vi.mock('components/notifications/actions', () => ({
  savePreferencesAction: vi.fn(),
  subscribePushAction: vi.fn(),
  unsubscribePushAction: vi.fn(),
}));

import { ServiceUnavailableError } from '../../../../server/clients/http';
import NotificationsPage from './page';

describe('/me/notifications page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  it('renders the preferences when the service answers', async () => {
    m.myPreferences.mockResolvedValue({ channels: { PUSH: true, SMS: true, EMAIL: true }, quietHours: null, smsOptedOut: false });
    render(await NotificationsPage());
    expect(screen.getByRole('heading', { name: 'Notificaciones' })).toBeInTheDocument();
    expect(screen.getByLabelText('Mensajes de texto (SMS)')).toBeChecked();
  });

  it('a service outage shows a friendly message instead of crashing; the opt-in still renders', async () => {
    m.myPreferences.mockRejectedValue(new ServiceUnavailableError('notifications', 'connect ECONNREFUSED 10.0.0.5:4006'));
    render(await NotificationsPage());
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar tus preferencias de notificaciones.');
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
    expect(screen.getByText('Este navegador no admite notificaciones en el dispositivo.')).toBeInTheDocument();
  });
});
