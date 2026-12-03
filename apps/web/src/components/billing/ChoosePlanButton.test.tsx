// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startCheckout } from '../../actions/billing';
import { ChoosePlanButton } from './ChoosePlanButton';

vi.mock('../../actions/billing', () => ({ startCheckout: vi.fn() }));

const checkoutMock = vi.mocked(startCheckout);

describe('ChoosePlanButton', () => {
  beforeEach(() => {
    checkoutMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('calls startCheckout with the restaurant and tier', async () => {
    checkoutMock.mockResolvedValueOnce({ ok: false, code: 'STRIPE_ERROR' });
    const user = userEvent.setup();
    render(<ChoosePlanButton restaurantId="r1" tier="MEDIUM" />);

    await user.click(screen.getByRole('button', { name: 'Elegir plan' }));

    expect(checkoutMock).toHaveBeenCalledWith({ restaurantId: 'r1', tier: 'MEDIUM' });
  });

  it('maps FORBIDDEN to its Spanish message', async () => {
    checkoutMock.mockResolvedValueOnce({ ok: false, code: 'FORBIDDEN' });
    const user = userEvent.setup();
    render(<ChoosePlanButton restaurantId="r1" tier="SMALL" />);

    await user.click(screen.getByRole('button', { name: 'Elegir plan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para realizar esta acción.');
  });

  it('maps STRIPE_ERROR to its Spanish message and re-enables the button', async () => {
    checkoutMock.mockResolvedValueOnce({ ok: false, code: 'STRIPE_ERROR' });
    const user = userEvent.setup();
    render(<ChoosePlanButton restaurantId="r1" tier="LARGE" />);

    await user.click(screen.getByRole('button', { name: 'Elegir plan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos conectar con el procesador de pagos. Intenta de nuevo.',
    );
    expect(screen.getByRole('button', { name: 'Elegir plan' })).toBeEnabled();
  });

  it('shows the generic message for an unknown code', async () => {
    checkoutMock.mockResolvedValueOnce({ ok: false, code: 'SOMETHING_NEW' });
    const user = userEvent.setup();
    render(<ChoosePlanButton restaurantId="r1" tier="SMALL" />);

    await user.click(screen.getByRole('button', { name: 'Elegir plan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos completar la solicitud.');
  });
});
