// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ respondToOfferAction: vi.fn() }));
vi.mock('./worker-actions', () => ({ respondToOfferAction: mocks.respondToOfferAction, applyToPostingAction: vi.fn() }));
vi.mock('./owner-actions', () => ({ respondToApplicationAction: vi.fn() }));

import { OfferResponseButtons } from './OfferResponseButtons';

describe('OfferResponseButtons (worker)', () => {
  beforeEach(() => mocks.respondToOfferAction.mockReset());
  afterEach(() => cleanup());

  it('links to Pagos when accepting needs payouts (PAYOUTS_NOT_ENABLED)', async () => {
    mocks.respondToOfferAction.mockResolvedValueOnce({ ok: false, scope: 'workerResponse', code: 'PAYOUTS_NOT_ENABLED' });
    const user = userEvent.setup();
    render(<OfferResponseButtons variant="worker" offerId="o1" />);
    await user.click(screen.getByRole('button', { name: 'Aceptar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Antes de aceptar, configura tus pagos.');
    expect(screen.getByRole('link', { name: 'Configurar pagos' })).toHaveAttribute('href', '/me/payouts');
  });

  it('shows no payouts link for other failures', async () => {
    mocks.respondToOfferAction.mockResolvedValueOnce({ ok: false, scope: 'workerResponse', code: 'CONFLICT' });
    const user = userEvent.setup();
    render(<OfferResponseButtons variant="worker" offerId="o1" />);
    await user.click(screen.getByRole('button', { name: 'Aceptar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta oferta ya no está disponible.');
    expect(screen.queryByRole('link')).toBeNull();
  });
});
