// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ applyToPostingAction: vi.fn() }));
vi.mock('./worker-actions', () => ({ applyToPostingAction: mocks.applyToPostingAction, respondToOfferAction: vi.fn() }));

import { ApplyButton } from './ApplyButton';

describe('ApplyButton', () => {
  beforeEach(() => mocks.applyToPostingAction.mockReset());
  afterEach(() => cleanup());

  it('shows success and sends the posting id', async () => {
    mocks.applyToPostingAction.mockResolvedValue({ ok: true, key: 'applied' });
    const user = userEvent.setup();
    render(<ApplyButton postingId="g1" />);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByText('Solicitud enviada.')).toBeInTheDocument();
    expect((mocks.applyToPostingAction.mock.calls[0]?.[1] as FormData).get('postingId')).toBe('g1');
  });

  it('links to the profile when the worker has none yet', async () => {
    mocks.applyToPostingAction.mockResolvedValue({ ok: false, scope: 'apply', code: 'UNPROCESSABLE' });
    const user = userEvent.setup();
    render(<ApplyButton postingId="g1" />);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Primero crea tu perfil.'));
    expect(screen.getByRole('link', { name: 'Crear mi perfil' })).toHaveAttribute('href', '/me/profile');
  });

  it('shows the already-applied and not-found copy without a profile link', async () => {
    mocks.applyToPostingAction.mockResolvedValueOnce({ ok: false, scope: 'apply', code: 'CONFLICT' });
    const user = userEvent.setup();
    render(<ApplyButton postingId="g1" />);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya aplicaste a este turno.');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('links to Pagos when payouts are not set up (PAYOUTS_NOT_ENABLED)', async () => {
    mocks.applyToPostingAction.mockResolvedValueOnce({ ok: false, scope: 'apply', code: 'PAYOUTS_NOT_ENABLED' });
    const user = userEvent.setup();
    render(<ApplyButton postingId="g1" />);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Antes de aplicar, configura tus pagos.');
    expect(screen.getByRole('link', { name: 'Configurar pagos' })).toHaveAttribute('href', '/me/payouts');
    expect(screen.queryByRole('link', { name: 'Crear mi perfil' })).toBeNull();
  });

  it('shows the busy note and disables Aplicar when the worker is busy (T1501)', () => {
    render(<ApplyButton postingId="g1" busy />);
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled();
    expect(screen.getByText('Ya tienes un turno a esa hora.')).toBeInTheDocument();
    expect(mocks.applyToPostingAction).not.toHaveBeenCalled();
  });

  it('shows the friendly copy when apply is refused as WORKER_BUSY (T1501)', async () => {
    mocks.applyToPostingAction.mockResolvedValueOnce({ ok: false, scope: 'apply', code: 'WORKER_BUSY' });
    const user = userEvent.setup();
    render(<ApplyButton postingId="g1" />);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tienes un turno a esa hora.');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('maps NOT_FOUND to the gone copy', async () => {
    mocks.applyToPostingAction.mockResolvedValueOnce({ ok: false, scope: 'apply', code: 'NOT_FOUND' });
    const user = userEvent.setup();
    render(<ApplyButton postingId="g1" />);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este turno ya no está disponible.');
  });
});
