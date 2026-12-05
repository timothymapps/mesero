// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createPostingAction: vi.fn() }));
vi.mock('./owner-actions', () => ({ createPostingAction: mocks.createPostingAction }));

import { PostingForm } from './PostingForm';

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByLabelText('Puesto'), 'COOK');
  await user.type(screen.getByLabelText('Fecha (hora de Puerto Rico)'), '2027-03-05');
  await user.type(screen.getByLabelText('Hora de inicio'), '18:00');
  await user.type(screen.getByLabelText('Hora de fin'), '23:00');
  await user.type(screen.getByLabelText('Tarifa por hora ($)'), '15');
  await user.click(screen.getByRole('button', { name: 'Publicar turno' }));
}

function keyOf(call: number): string {
  const fd = mocks.createPostingAction.mock.calls[call]?.[1] as FormData;
  return String(fd.get('idempotencyKey'));
}

describe('PostingForm', () => {
  beforeEach(() => {
    mocks.createPostingAction.mockReset();
  });
  afterEach(() => cleanup());

  it('sends the restaurant, the fields and a UUID idempotency key', async () => {
    mocks.createPostingAction.mockResolvedValue({ ok: true, key: 'posted' });
    const user = userEvent.setup();
    render(<PostingForm restaurantId="r1" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publicar turno' })).toBeEnabled());

    await fillAndSubmit(user);

    await waitFor(() => expect(screen.getByText('Turno publicado.')).toBeInTheDocument());
    const fd = mocks.createPostingAction.mock.calls[0]?.[1] as FormData;
    expect(fd.get('restaurantId')).toBe('r1');
    expect(fd.get('positionCode')).toBe('COOK');
    expect(fd.get('date')).toBe('2027-03-05');
    expect(fd.get('startTime')).toBe('18:00');
    expect(fd.get('endTime')).toBe('23:00');
    expect(fd.get('rate')).toBe('15');
    expect(keyOf(0)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('reuses the same key on a retry after an error', async () => {
    mocks.createPostingAction.mockResolvedValueOnce({ ok: false, scope: 'posting', code: 'UNAVAILABLE' }).mockResolvedValueOnce({ ok: true, key: 'posted' });
    const user = userEvent.setup();
    render(<PostingForm restaurantId="r1" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publicar turno' })).toBeEnabled());

    await fillAndSubmit(user);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No pudimos crear el turno ahora. Intenta de nuevo.'));
    await user.click(screen.getByRole('button', { name: 'Publicar turno' }));
    await waitFor(() => expect(mocks.createPostingAction).toHaveBeenCalledTimes(2));

    expect(keyOf(1)).toBe(keyOf(0));
  });

  it('shows the rate-below-minimum copy', async () => {
    mocks.createPostingAction.mockResolvedValue({ ok: false, scope: 'posting', code: 'RATE_BELOW_MINIMUM' });
    const user = userEvent.setup();
    render(<PostingForm restaurantId="r1" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publicar turno' })).toBeEnabled());
    await fillAndSubmit(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('La tarifa está por debajo del mínimo permitido.');
    expect(screen.queryByRole('link', { name: 'Ir a Pagos' })).not.toBeInTheDocument();
  });

  it('T1303: a payment hold (402) says why and links to Pagos for this restaurant', async () => {
    mocks.createPostingAction.mockResolvedValue({ ok: false, scope: 'posting', code: 'PAYMENT_REQUIRED' });
    const user = userEvent.setup();
    render(<PostingForm restaurantId="r1" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publicar turno' })).toBeEnabled());
    await fillAndSubmit(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Tienes un cobro pendiente. Actualiza tu tarjeta en Pagos para publicar turnos.');
    expect(alert).not.toHaveTextContent('No pudimos crear el turno ahora.');
    expect(screen.getByRole('link', { name: 'Ir a Pagos' })).toHaveAttribute('href', '/payments/r1');
  });
});
