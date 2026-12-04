// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ myAccount: vi.fn() }));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1', name: 'Ana R' })) }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('components/payouts/actions', () => ({ startOnboardingAction: vi.fn() }));
vi.mock('../../../../server/clients', async () => {
  const http = await import('../../../../server/clients/http');
  return {
    payments: () => ({ myAccount: m.myAccount }),
    workerContext: (userId: string) => ({ userId, scopes: [] }),
    ServiceError: http.ServiceError,
    ServiceUnavailableError: http.ServiceUnavailableError,
  };
});

import { ServiceError, ServiceUnavailableError } from '../../../../server/clients/http';
import PayoutsPage from './page';

describe('/me/payouts page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  it('no account yet: explains it and offers "Configurar pagos"', async () => {
    m.myAccount.mockRejectedValue(new (ServiceError as unknown as new (...a: unknown[]) => Error)('payments', 404, 'NOT_FOUND'));
    render(await PayoutsPage());
    expect(screen.getByRole('heading', { name: 'Pagos' })).toBeInTheDocument();
    expect(screen.getByText('Todavía no has configurado tu cuenta de pago.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configurar pagos' })).toBeInTheDocument();
  });

  it('details pending: "Continuar configuración"', async () => {
    m.myAccount.mockResolvedValue({ detailsSubmitted: false, chargesEnabled: false, payoutsEnabled: false });
    render(await PayoutsPage());
    expect(screen.getByText(/Tu cuenta de pago está en configuración/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar configuración' })).toBeInTheDocument();
  });

  it('payouts active: no setup button', async () => {
    m.myAccount.mockResolvedValue({ detailsSubmitted: true, chargesEnabled: true, payoutsEnabled: true });
    render(await PayoutsPage());
    expect(screen.getByText('Tu cuenta de pago está activa. Recibirás aquí tus pagos.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a service outage shows a friendly message and no service text', async () => {
    m.myAccount.mockRejectedValue(new ServiceUnavailableError('payments', 'connect ECONNREFUSED 10.0.0.9:4009'));
    render(await PayoutsPage());
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar tu cuenta de pago ahora.');
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
  });
});
