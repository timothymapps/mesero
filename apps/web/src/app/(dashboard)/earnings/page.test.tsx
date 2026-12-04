// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The error class comes from the mock below, so the page's instanceof check sees the same class.
const m = vi.hoisted(() => ({
  earnings: vi.fn(),
  ServiceUnavailableError: null as unknown as new (detail: string) => Error,
}));

vi.mock('server-only', () => ({}));
vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'w1', name: 'Ana R' })) }));
vi.mock('../../../server/clients', () => {
  class ServiceError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {}
  m.ServiceUnavailableError = ServiceUnavailableError;
  return {
    ServiceError,
    ServiceUnavailableError,
    workerContext: (userId: string) => ({ userId, scopes: [] }),
    payments: () => ({ earnings: m.earnings }),
  };
});

import EarningsPage from './page';

const paid = {
  matchId: '22222222-2222-4222-8222-222222222222',
  restaurantName: 'Casa Pepe',
  hourlyRateCents: 1500,
  minutes: 240,
  payCents: 6000,
  status: 'SUCCEEDED',
  shiftEndAt: '2027-03-01T03:00:00.000Z',
  paidAt: '2027-03-02T12:00:00.000Z',
};
const awaiting = {
  matchId: '33333333-3333-4333-8333-333333333333',
  restaurantName: 'La Fonda',
  hourlyRateCents: 1200,
  minutes: 300,
  payCents: null,
  status: 'PENDING',
  shiftEndAt: '2027-03-05T03:00:00.000Z',
  paidAt: null,
};

describe('/earnings page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  it('lists each shift with restaurant, rate, hours, pay and status', async () => {
    m.earnings.mockResolvedValue({ items: [paid] });
    render(await EarningsPage());
    expect(screen.getByRole('heading', { name: 'Mis ganancias' })).toBeInTheDocument();
    expect(screen.getByText('Casa Pepe')).toBeInTheDocument();
    expect(screen.getByText('$15.00 por hora')).toBeInTheDocument();
    expect(screen.getByText('4:00')).toBeInTheDocument();
    expect(screen.getByText('$60.00')).toBeInTheDocument();
    expect(screen.getByText('Pagado')).toBeInTheDocument();
    expect(screen.getByText(/Pagado el/)).toBeInTheDocument();
  });

  it('shows "Por confirmar" when the pay is not known yet', async () => {
    m.earnings.mockResolvedValue({ items: [awaiting] });
    render(await EarningsPage());
    expect(screen.getAllByText('Por confirmar')).toHaveLength(2); // pay and payout status
    expect(screen.queryByText('Pendiente')).toBeNull();
  });

  it('shows the worker their payout, not the restaurant charge: a failed charge already paid out reads "Pagado"', async () => {
    m.earnings.mockResolvedValue({ items: [{ ...paid, status: 'FAILED' }, { ...awaiting, payCents: 6000, status: 'FAILED' }] });
    render(await EarningsPage());
    expect(screen.queryByText('Falló')).toBeNull();
    expect(screen.getByText('Pagado')).toBeInTheDocument();
    expect(screen.getByText('En proceso')).toBeInTheDocument();
  });

  it('the total counts only pay that has been paid out', async () => {
    m.earnings.mockResolvedValue({ items: [paid, awaiting] });
    render(await EarningsPage());
    expect(screen.getByText('Total pagado: $60.00')).toBeInTheDocument();
  });

  it('always shows the tips line', async () => {
    m.earnings.mockResolvedValue({ items: [] });
    render(await EarningsPage());
    expect(screen.getByText('Las propinas no pasan por MeseroPR.')).toBeInTheDocument();
    expect(screen.getByText('Todavía no tienes turnos.')).toBeInTheDocument();
  });

  it('a service outage shows a friendly message and no service text', async () => {
    m.earnings.mockRejectedValue(new m.ServiceUnavailableError('connect ECONNREFUSED 10.0.0.9:4009'));
    render(await EarningsPage());
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar tus ganancias ahora.');
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
    expect(screen.getByText('Las propinas no pasan por MeseroPR.')).toBeInTheDocument();
  });
});
