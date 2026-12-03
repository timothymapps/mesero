// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UNLIMITED_SEATS } from '../../server/billing/plans';
import { StatusPanel, statusLabel } from './StatusPanel';
import type { RestaurantBilling } from './types';

const base: RestaurantBilling = {
  id: 'r1',
  name: 'Casa Ejemplo',
  tier: null,
  status: null,
  currentPeriodEnd: null,
  seatsUsed: 2,
  seatLimit: null,
};

describe('StatusPanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows "Sin plan" when there is no subscription', () => {
    render(<StatusPanel restaurant={base} />);

    expect(screen.getByText('Casa Ejemplo')).toBeInTheDocument();
    expect(screen.getAllByText('Sin plan').length).toBeGreaterThan(0);
    expect(screen.getByText('Sin fecha de renovación')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('shows "ilimitados" for the unlimited seat limit', () => {
    render(
      <StatusPanel
        restaurant={{ ...base, tier: 'LARGE', status: 'active', seatLimit: UNLIMITED_SEATS, seatsUsed: 5 }}
      />,
    );

    expect(screen.getByText('Grande')).toBeInTheDocument();
    expect(screen.getByText('5 / ilimitados')).toBeInTheDocument();
  });

  it('shows seats used over the limit for a capped plan and a Spanish status label', () => {
    render(
      <StatusPanel
        restaurant={{
          ...base,
          tier: 'SMALL',
          status: 'past_due',
          seatLimit: 8,
          seatsUsed: 3,
          currentPeriodEnd: new Date('2027-01-15T12:00:00Z'),
        }}
      />,
    );

    expect(screen.getByText('Pequeño')).toBeInTheDocument();
    expect(screen.getByText('Pago atrasado')).toBeInTheDocument();
    expect(screen.getByText('3 / 8')).toBeInTheDocument();
  });

  it('falls back to the raw Stripe status for unknown values', () => {
    expect(statusLabel('paused')).toBe('paused');
    expect(statusLabel('active')).toBe('Activa');
  });
});
