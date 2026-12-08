// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ confirmHoursAction: vi.fn(), refresh: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock('./actions', () => ({ confirmHoursAction: m.confirmHoursAction }));

import { ConfirmHoursForm } from './ConfirmHoursForm';

const R = '11111111-1111-4111-8111-111111111111';
const M = '22222222-2222-4222-8222-222222222222';

function renderForm(proposedMinutes = 300) {
  return render(
    <ConfirmHoursForm
      restaurantId={R}
      matchId={M}
      shiftEndAt="2027-03-05T03:00:00.000Z"
      hourlyRateCents={1500}
      proposedMinutes={proposedMinutes}
      autoConfirmAt="2027-03-05T05:00:00.000Z"
    />,
  );
}

describe('ConfirmHoursForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.confirmHoursAction.mockResolvedValue({ ok: true });
  });
  afterEach(() => cleanup());

  it('with no card saved, says so next to the button and links to Método de pago; confirming stays allowed', async () => {
    render(
      <ConfirmHoursForm
        restaurantId={R}
        matchId={M}
        shiftEndAt="2027-03-05T03:00:00.000Z"
        hourlyRateCents={1500}
        proposedMinutes={300}
        autoConfirmAt={null}
        hasCard={false}
      />,
    );
    expect(screen.getByText('Sin tarjeta guardada: el cobro se intentará cuando añadas una tarjeta.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a Método de pago' })).toHaveAttribute('href', '#payment-method');
    expect(screen.getByRole('button', { name: 'Confirmar horas' })).toBeEnabled();
  });

  it('with a card saved, there is no no-card warning', () => {
    renderForm(300);
    expect(screen.queryByText(/Sin tarjeta guardada/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ir a Método de pago' })).toBeNull();
  });

  it('prefills the proposed hours and shows the pay preview and the auto-confirm date', () => {
    renderForm(300);
    expect(screen.getByLabelText('Horas')).toHaveValue(5);
    expect(screen.getByLabelText('Minutos')).toHaveValue(0);
    expect(screen.getByText('5:00')).toBeInTheDocument();
    // 1500 cents × 300 min ÷ 60 = 7500 cents
    expect(screen.getByText('$75.00')).toBeInTheDocument();
    expect(screen.getByText(/Se confirma automáticamente el/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Motivo del cambio')).toBeNull();
  });

  it('changed hours without a reason show an error and make no call', async () => {
    const user = userEvent.setup();
    renderForm(300);
    const hours = screen.getByLabelText('Horas');
    await user.clear(hours);
    await user.type(hours, '4');
    await user.click(screen.getByRole('button', { name: 'Confirmar horas' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe el motivo para cambiar las horas.');
    expect(m.confirmHoursAction).not.toHaveBeenCalled();
  });

  it('changed hours with a reason send the hours and the reason to the action', async () => {
    const user = userEvent.setup();
    renderForm(300);
    const hours = screen.getByLabelText('Horas');
    await user.clear(hours);
    await user.type(hours, '4');
    await user.type(screen.getByLabelText('Motivo del cambio'), 'Salió antes');
    await user.click(screen.getByRole('button', { name: 'Confirmar horas' }));
    await waitFor(() => expect(m.confirmHoursAction).toHaveBeenCalledTimes(1));
    const [restaurantId, matchId, fd] = m.confirmHoursAction.mock.calls[0] as unknown as [string, string, FormData];
    expect(restaurantId).toBe(R);
    expect(matchId).toBe(M);
    expect(fd.get('hours')).toBe('4');
    expect(fd.get('minutes')).toBe('00');
    expect(fd.get('reason')).toBe('Salió antes');
  });

  it('unchanged hours submit without requiring a reason', async () => {
    const user = userEvent.setup();
    renderForm(300);
    await user.click(screen.getByRole('button', { name: 'Confirmar horas' }));
    await waitFor(() => expect(m.confirmHoursAction).toHaveBeenCalledTimes(1));
    const fd = m.confirmHoursAction.mock.calls[0] as unknown as [string, string, FormData];
    expect(fd[2].get('reason')).toBe('');
  });

  it('a service error shows the Spanish copy for its code', async () => {
    const user = userEvent.setup();
    m.confirmHoursAction.mockResolvedValue({ ok: false, code: 'NOT_CONFIRMABLE' });
    renderForm(300);
    await user.click(screen.getByRole('button', { name: 'Confirmar horas' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este turno ya no se puede confirmar desde aquí.');
  });
});
