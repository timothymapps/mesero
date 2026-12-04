// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { NotificationPreferencesDto } from '@mesero/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ savePreferencesAction: vi.fn() }));
vi.mock('./actions', () => ({ savePreferencesAction: m.savePreferencesAction }));

import { PreferencesForm } from './PreferencesForm';

const prefs: NotificationPreferencesDto = {
  channels: { PUSH: true, SMS: false, EMAIL: true },
  quietHours: { startMinute: 1320, endMinute: 420 },
  smsOptedOut: false,
};

describe('PreferencesForm', () => {
  beforeEach(() => {
    m.savePreferencesAction.mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the channel switches and the quiet hours as HH:MM', () => {
    render(<PreferencesForm initial={prefs} />);
    expect(screen.getByLabelText('Notificaciones en este dispositivo')).toBeChecked();
    expect(screen.getByLabelText('Mensajes de texto (SMS)')).not.toBeChecked();
    expect(screen.getByLabelText('Desde')).toHaveValue('22:00');
    expect(screen.getByLabelText('Hasta')).toHaveValue('07:00');
    expect(screen.queryByText(/Respondiste STOP/)).toBeNull();
  });

  it('shows the STOP note when SMS is opted out', () => {
    render(<PreferencesForm initial={{ ...prefs, smsOptedOut: true }} />);
    expect(screen.getByText('Respondiste STOP; responde START para volver a recibir SMS.')).toBeInTheDocument();
  });

  it('does not show EMAIL but keeps its value in a hidden field', () => {
    const { container } = render(<PreferencesForm initial={{ ...prefs, channels: { ...prefs.channels, EMAIL: false } }} />);
    expect(screen.queryByText(/correo/i)).toBeNull();
    expect(container.querySelector('input[name="EMAIL"]')).toHaveValue('false');
  });

  it('submits the times as HH:MM strings for the action to convert to minutes', async () => {
    const user = userEvent.setup();
    render(<PreferencesForm initial={{ ...prefs, quietHours: null }} />);
    await user.type(screen.getByLabelText('Desde'), '21:15');
    await user.type(screen.getByLabelText('Hasta'), '06:45');
    await user.click(screen.getByRole('button', { name: 'Guardar preferencias' }));

    await waitFor(() => expect(m.savePreferencesAction).toHaveBeenCalled());
    const fd = m.savePreferencesAction.mock.calls[0]?.[1] as FormData;
    expect(fd.get('quietFrom')).toBe('21:15');
    expect(fd.get('quietTo')).toBe('06:45');
    expect(fd.get('PUSH')).toBe('on');
    expect(fd.has('SMS')).toBe(false);
    expect(fd.get('EMAIL')).toBe('true');
  });
});
