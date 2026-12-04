// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ setAutoPayAction: vi.fn() }));

vi.mock('./actions', () => ({ setAutoPayAction: m.setAutoPayAction }));

import { AutoPayCard, type AutoPayCardProps } from './AutoPayCard';

const R = '11111111-1111-4111-8111-111111111111';
const W1 = '33333333-3333-4333-8333-333333333333';
const W2 = '44444444-4444-4444-8444-444444444444';

const workers: AutoPayCardProps['workers'] = [
  { userId: W1, name: 'Ana R.', photoUrl: null, shifts: 3 },
  { userId: W2, name: null, photoUrl: null, shifts: 1 },
];

function renderCard(setting: AutoPayCardProps['setting'], list = workers) {
  return render(<AutoPayCard restaurantId={R} setting={setting} workers={list} />);
}

describe('AutoPayCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.setAutoPayAction.mockResolvedValue({ ok: true });
  });
  afterEach(() => cleanup());

  it('shows the title, the explanation and the three modes with the saved one checked', () => {
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    expect(screen.getByRole('heading', { name: 'Pago automático' })).toBeInTheDocument();
    expect(screen.getByText('Las horas se confirman y se cobran al terminar el turno, sin esperar tu confirmación.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Apagado' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Todos los trabajadores' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Trabajadores seleccionados' })).toBeEnabled();
  });

  it('without a saved card, only Apagado can be chosen and a note points to the card section', () => {
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: false });
    expect(screen.getByRole('radio', { name: 'Apagado' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Todos los trabajadores' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Trabajadores seleccionados' })).toBeDisabled();
    expect(screen.getByText('Añade una tarjeta antes de activar el pago automático.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a Método de pago' })).toHaveAttribute('href', '#method-title');
  });

  it('with a saved card, the note is not shown', () => {
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    expect(screen.queryByText('Añade una tarjeta antes de activar el pago automático.')).toBeNull();
  });

  it('SELECTED shows the checklist: name, shift count, and the fallback name for a worker without a summary', () => {
    renderCard({ mode: 'SELECTED', workerUserIds: [W1], hasPaymentMethod: true });
    const list = screen.getByRole('group', { name: 'Trabajadores' });
    const first = within(list).getByRole('checkbox', { name: /Ana R\./ });
    expect(first).toBeChecked();
    expect(within(list).getByText('Trabajó 3 turnos')).toBeInTheDocument();
    const second = within(list).getByRole('checkbox', { name: /Trabajador/ });
    expect(second).not.toBeChecked();
    expect(within(list).getByText('Trabajó 1 turno')).toBeInTheDocument();
  });

  it('the checklist is hidden for OFF and ALL', async () => {
    const user = userEvent.setup();
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    expect(screen.queryByRole('checkbox')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Todos los trabajadores' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('SELECTED with nothing ticked disables Guardar', async () => {
    const user = userEvent.setup();
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    await user.click(screen.getByRole('radio', { name: 'Trabajadores seleccionados' }));
    expect(screen.getByRole('button', { name: 'Guardar pago automático' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /Trabajador/ }));
    expect(screen.getByRole('button', { name: 'Guardar pago automático' })).toBeEnabled();
  });

  it('saving ALL sends only the mode and reports success', async () => {
    const user = userEvent.setup();
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    await user.click(screen.getByRole('radio', { name: 'Todos los trabajadores' }));
    await user.click(screen.getByRole('button', { name: 'Guardar pago automático' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Cambios guardados.'));
    expect(m.setAutoPayAction).toHaveBeenCalledWith(R, { mode: 'ALL' });
  });

  it('saving SELECTED sends the ticked worker ids', async () => {
    const user = userEvent.setup();
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    await user.click(screen.getByRole('radio', { name: 'Trabajadores seleccionados' }));
    await user.click(screen.getByRole('checkbox', { name: /Ana R\./ }));
    await user.click(screen.getByRole('button', { name: 'Guardar pago automático' }));
    await waitFor(() => expect(m.setAutoPayAction).toHaveBeenCalledWith(R, { mode: 'SELECTED', workerUserIds: [W1] }));
  });

  it('a refused save shows the Spanish message for its code', async () => {
    m.setAutoPayAction.mockResolvedValue({ ok: false, code: 'PAYMENT_METHOD_REQUIRED' });
    const user = userEvent.setup();
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    await user.click(screen.getByRole('radio', { name: 'Todos los trabajadores' }));
    await user.click(screen.getByRole('button', { name: 'Guardar pago automático' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Añade una tarjeta antes de activar el pago automático.'));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('an unknown error code falls back to the outage message', async () => {
    m.setAutoPayAction.mockResolvedValue({ ok: false, code: 'UNAVAILABLE' });
    const user = userEvent.setup();
    renderCard({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true });
    await user.click(screen.getByRole('button', { name: 'Guardar pago automático' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No pudimos guardar el pago automático.'));
  });
});
