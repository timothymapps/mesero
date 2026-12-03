// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingView } from './BillingView';
import type { RestaurantBilling } from './types';

vi.mock('../../actions/billing', () => ({ startCheckout: vi.fn() }));

const restaurants: RestaurantBilling[] = [
  {
    id: 'r1',
    name: 'Casa Ejemplo',
    tier: 'SMALL',
    status: 'active',
    currentPeriodEnd: new Date('2027-01-15T12:00:00Z'),
    seatsUsed: 3,
    seatLimit: 8,
  },
];

describe('BillingView (E28: hidden while subscriptions are off)', () => {
  afterEach(() => {
    cleanup();
  });

  it('flag false: shows the free-launch message and no "Elegir plan" button', () => {
    render(<BillingView subscriptionRequired={false} checkout={null} restaurants={[]} />);

    expect(screen.getByText('Gratis durante el lanzamiento')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Elegir plan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('flag true: shows three "Elegir plan" buttons per restaurant', () => {
    render(<BillingView subscriptionRequired checkout={null} restaurants={restaurants} />);

    expect(screen.queryByText('Gratis durante el lanzamiento')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Elegir plan' })).toHaveLength(3);
  });

  it('shows the checkout banner for success and cancelled returns', () => {
    const { unmount } = render(
      <BillingView subscriptionRequired checkout="success" restaurants={restaurants} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('¡Listo! Tu suscripción se está activando.');
    unmount();

    render(<BillingView subscriptionRequired checkout="cancelled" restaurants={restaurants} />);
    expect(screen.getByRole('status')).toHaveTextContent('Pago cancelado.');
  });
});
