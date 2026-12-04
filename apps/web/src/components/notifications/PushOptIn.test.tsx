// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./actions', () => ({ subscribePushAction: vi.fn(), unsubscribePushAction: vi.fn() }));

import { PushOptIn } from './PushOptIn';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
}

describe('PushOptIn', () => {
  beforeEach(() => {
    setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0');
  });
  afterEach(() => {
    cleanup();
    Object.defineProperty(window.navigator, 'standalone', { value: undefined, configurable: true });
  });

  it('explains what notifications are for', () => {
    render(<PushOptIn vapidPublicKey="BPUB" />);
    expect(screen.getByText(/Te avisamos cuando te asignen o cambien un turno/)).toBeInTheDocument();
  });

  it('unsupported browser: says so and offers no button', () => {
    // jsdom has no service worker or PushManager.
    render(<PushOptIn vapidPublicKey="BPUB" />);
    expect(screen.getByText('Este navegador no admite notificaciones en el dispositivo.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('iPhone Safari not installed: asks to add the app to the home screen first', () => {
    setUserAgent(IPHONE);
    Object.defineProperty(window.navigator, 'standalone', { value: false, configurable: true });
    render(<PushOptIn vapidPublicKey="BPUB" />);
    expect(screen.getByText(/primero agrega MeseroPR a tu pantalla de inicio/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('no VAPID key: shows that push is not available yet', () => {
    Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true });
    Object.defineProperty(window, 'Notification', { value: { permission: 'default' }, configurable: true });
    Object.defineProperty(window.navigator, 'serviceWorker', { value: {}, configurable: true });
    render(<PushOptIn vapidPublicKey="" />);
    expect(screen.getByText('Las notificaciones en este dispositivo no están disponibles todavía.')).toBeInTheDocument();
  });
});
