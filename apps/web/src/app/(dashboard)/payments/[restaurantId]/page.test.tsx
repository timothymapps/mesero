// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The error classes are taken from the mocks below, so the page's instanceof checks see the same classes.
const m = vi.hoisted(() => ({
  charges: vi.fn(),
  paymentMethod: vi.fn(),
  autoPay: vi.fn(),
  listMatches: vi.fn(),
  requireMembership: vi.fn(),
  notFound: vi.fn(),
  AuthzError: null as unknown as new (code: string) => Error,
  ServiceError: null as unknown as new (code: string) => Error,
  ServiceUnavailableError: null as unknown as new (detail: string) => Error,
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    m.notFound();
    throw new Error('NEXT_NOT_FOUND');
  },
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('server-only', () => ({}));
vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1', name: 'Ana R' })) }));
vi.mock('../../../../server/authz', () => {
  class AuthzError extends Error {}
  m.AuthzError = AuthzError;
  return { AuthzError, requireMembership: m.requireMembership };
});
vi.mock('../../../../server/clients', () => {
  class ServiceError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {}
  m.ServiceError = ServiceError;
  m.ServiceUnavailableError = ServiceUnavailableError;
  return {
    ServiceError,
    ServiceUnavailableError,
    restaurantContext: (membership: { userId: string; restaurantId: string }) => ({ userId: membership.userId, tenantId: membership.restaurantId, scopes: [] }),
    payments: () => ({ charges: m.charges, paymentMethod: m.paymentMethod, autoPay: m.autoPay }),
    marketplace: () => ({ listMatches: m.listMatches }),
  };
});
vi.mock('components/payments/actions', () => ({
  confirmHoursAction: vi.fn(),
  startCardSetupAction: vi.fn(),
  finishCardSetupAction: vi.fn(),
  setAutoPayAction: vi.fn(),
}));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn() }));
vi.mock('@stripe/react-stripe-js', () => ({ Elements: ({ children }: { children: unknown }) => children, PaymentElement: () => null, useStripe: () => null, useElements: () => null }));

import RestaurantPaymentsPage from './page';

const R = '11111111-1111-4111-8111-111111111111';
const PENDING_ID = '22222222-2222-4222-8222-222222222222';
const PAID_ID = '33333333-3333-4333-8333-333333333333';
const FAILED_ID = '44444444-4444-4444-8444-444444444444';

const base = {
  workerUserId: 'w1',
  hourlyRateCents: 1500,
  scheduledMinutes: 300,
  proposedMinutes: 300,
  confirmedMinutes: null,
  payCents: null,
  feeCents: null,
  totalChargeCents: null,
  failureCode: null,
  autoConfirmAt: null,
  disputed: false,
};

const pending = { ...base, matchId: PENDING_ID, status: 'PENDING', shiftEndAt: '2027-03-05T03:00:00.000Z', autoConfirmAt: '2027-03-05T05:00:00.000Z', confirmedAt: null };
const paid = {
  ...base,
  matchId: PAID_ID,
  status: 'SUCCEEDED',
  shiftEndAt: '2027-03-01T03:00:00.000Z',
  confirmedMinutes: 240,
  proposedMinutes: 240,
  scheduledMinutes: 240,
  payCents: 6000,
  feeCents: 250,
  totalChargeCents: 6250,
  confirmedAt: '2027-03-01T10:00:00.000Z',
};
const failed = { ...paid, matchId: FAILED_ID, status: 'FAILED', failureCode: 'card_declined', payCents: 4500, totalChargeCents: 4500, feeCents: 0, confirmedMinutes: 180 };

function page() {
  return RestaurantPaymentsPage({ params: Promise.resolve({ restaurantId: R }) });
}

describe('/payments/[restaurantId] page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_test_abc');
    m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER', restaurantId: R, userId: 'u1' } });
    m.paymentMethod.mockResolvedValue({ brand: 'visa', last4: '4242' });
    m.autoPay.mockResolvedValue({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true, updatedAt: null });
    m.listMatches.mockResolvedValue([]);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('a non-member gets not found and no payments call', async () => {
    m.requireMembership.mockRejectedValue(new m.AuthzError('NOT_FOUND'));
    await expect(page()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(m.notFound).toHaveBeenCalled();
    expect(m.charges).not.toHaveBeenCalled();
  });

  it('feeEnabled false: no fee column, no fee label and no $0.00 fee anywhere (E26)', async () => {
    m.charges.mockResolvedValue({ feeEnabled: false, items: [pending, { ...paid, feeCents: 0, totalChargeCents: 6000 }] });
    render(await page());
    expect(screen.queryByText('Cargo de servicio')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Cargo de servicio' })).toBeNull();
    expect(screen.queryByText('$0.00')).toBeNull();
  });

  it('feeEnabled true: the fee column and each fee amount are shown (E27)', async () => {
    m.charges.mockResolvedValue({ feeEnabled: true, items: [paid] });
    render(await page());
    expect(screen.getByRole('columnheader', { name: 'Cargo de servicio' })).toBeInTheDocument();
    const row = screen.getByText('Pagado').closest('tr') as HTMLElement;
    expect(within(row).getByText('$2.50')).toBeInTheDocument();
    expect(within(row).getByText('$62.50')).toBeInTheDocument();
  });

  it('a pending shift is in "Horas por confirmar" with its proposed hours prefilled', async () => {
    m.charges.mockResolvedValue({ feeEnabled: false, items: [pending] });
    render(await page());
    const section = screen.getByRole('region', { name: 'Horas por confirmar' });
    expect(within(section).getByLabelText('Horas')).toHaveValue(5);
    expect(within(section).getByLabelText('Minutos')).toHaveValue(0);
  });

  it('the card line shows brand and last four digits, or none when no card is saved', async () => {
    m.charges.mockResolvedValue({ feeEnabled: false, items: [] });
    const first = render(await page());
    expect(screen.getByText('visa •••• 4242')).toBeInTheDocument();
    first.unmount();

    m.paymentMethod.mockResolvedValue(null);
    render(await page());
    expect(screen.getByText('Todavía no tienes una tarjeta guardada.')).toBeInTheDocument();
  });

  it('a pending shift with no card saved shows the no-card warning and link next to its button', async () => {
    m.paymentMethod.mockResolvedValue(null);
    m.charges.mockResolvedValue({ feeEnabled: false, items: [pending] });
    render(await page());
    const section = screen.getByRole('region', { name: 'Horas por confirmar' });
    expect(within(section).getByText('Sin tarjeta guardada: el cobro se intentará cuando añadas una tarjeta.')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'Ir a Método de pago' })).toHaveAttribute('href', '#payment-method');
    expect(within(section).getByRole('button', { name: 'Confirmar horas' })).toBeEnabled();
  });

  it('a pending shift with a card saved shows no no-card warning', async () => {
    m.charges.mockResolvedValue({ feeEnabled: false, items: [pending] });
    render(await page());
    expect(screen.queryByText(/Sin tarjeta guardada/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ir a Método de pago' })).toBeNull();
  });

  it('a failed charge shows the failed-charge help text', async () => {
    m.charges.mockResolvedValue({ feeEnabled: false, items: [failed] });
    render(await page());
    expect(screen.getByText('Falló')).toBeInTheDocument();
    expect(screen.getByText(/El cargo falló\. Actualiza tu método de pago/)).toBeInTheDocument();
  });

  it('a service outage shows a friendly message and no service text', async () => {
    m.charges.mockRejectedValue(new m.ServiceUnavailableError('connect ECONNREFUSED 10.0.0.9:4009'));
    render(await page());
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar los pagos ahora.');
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
  });

  it('a service error from Payments is also shown as the friendly outage message', async () => {
    m.charges.mockRejectedValue(new m.ServiceError('UNAVAILABLE'));
    render(await page());
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar los pagos ahora.');
  });

  describe('Pago automático', () => {
    it('the owner sees the card, with the saved setting and the checklist for SELECTED', async () => {
      m.charges.mockResolvedValue({ feeEnabled: false, items: [{ ...paid, workerUserId: 'w1' }] });
      m.autoPay.mockResolvedValue({ mode: 'SELECTED', workerUserIds: ['w1'], hasPaymentMethod: true, updatedAt: '2027-03-01T10:00:00.000Z' });
      m.listMatches.mockResolvedValue([
        { workerUserId: 'w1', worker: { userId: 'w1', firstName: 'Ana', lastInitial: 'R', photoUrl: null, positions: [], ratingAvg: null, ratingCount: 0 } },
      ]);
      render(await page());
      expect(m.autoPay).toHaveBeenCalled();
      expect(screen.getByRole('heading', { name: 'Pago automático' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Trabajadores seleccionados' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: /Ana R\./ })).toBeChecked();
    });

    it('a manager does not see the card and its setting is not read', async () => {
      m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'MANAGER', restaurantId: R, userId: 'u1' } });
      m.charges.mockResolvedValue({ feeEnabled: false, items: [paid] });
      render(await page());
      expect(screen.queryByRole('heading', { name: 'Pago automático' })).toBeNull();
      expect(screen.queryByRole('radio')).toBeNull();
      expect(m.autoPay).not.toHaveBeenCalled();
      // The rest of the page is still there for a manager.
      expect(screen.getByRole('heading', { name: 'Método de pago' })).toBeInTheDocument();
    });

    it('a charge paid automatically shows the badge; a manually confirmed one does not', async () => {
      m.charges.mockResolvedValue({ feeEnabled: false, items: [{ ...paid, autoPaid: true }, { ...failed, matchId: '55555555-5555-4555-8555-555555555555', autoPaid: false }] });
      render(await page());
      const autoRow = screen.getAllByRole('row').find((row) => row.textContent?.includes('Pagado')) as HTMLElement;
      expect(within(autoRow).getByText('Pago automático')).toBeInTheDocument();
      const manualRow = screen.getByText('Falló').closest('tr') as HTMLElement;
      expect(within(manualRow).queryByText('Pago automático')).toBeNull();
    });
  });
});
