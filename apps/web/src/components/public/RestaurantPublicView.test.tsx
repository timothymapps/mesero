// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PublicRestaurant } from '../../server/public/restaurants';
import { RestaurantPublicView } from './RestaurantPublicView';

const base: PublicRestaurant = {
  id: 'r1',
  name: 'La Fonda',
  slug: 'la-fonda',
  townCode: 'SAN_JUAN',
  description: null,
  logoUrl: null,
  tipPolicy: 'POOLED',
  tipNote: 'Se reparte cada viernes',
  cuisineTypes: [],
};

describe('RestaurantPublicView', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows the tip policy label, note and the off-app line', () => {
    render(<RestaurantPublicView restaurant={base} />);
    expect(screen.getByRole('heading', { name: 'Propinas' })).toBeInTheDocument();
    expect(screen.getByText('Pozo común')).toBeInTheDocument();
    expect(screen.getByText('Se reparte cada viernes')).toBeInTheDocument();
    expect(
      screen.getByText('Las propinas se manejan directamente en el restaurante, fuera de la app.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Calificaciones próximamente')).toBeInTheDocument();
    expect(screen.getByText('Ubicado en San Juan')).toBeInTheDocument();
  });

  it('never renders an address even if the caller passes one', () => {
    const leaky = { ...base, addressLine: 'Calle Secreta 99, Hato Rey' } as unknown as PublicRestaurant;
    const { container } = render(<RestaurantPublicView restaurant={leaky} />);
    expect(container.innerHTML).not.toContain('Calle Secreta');
    expect(container.innerHTML).not.toContain('Hato Rey');
    expect(container.textContent).not.toContain('Calle Secreta');
  });

  it('shows the logo when set and initials when not', () => {
    const { unmount } = render(<RestaurantPublicView restaurant={{ ...base, logoUrl: 'https://cdn.example.com/fonda.png' }} />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveAttribute('src', 'https://cdn.example.com/fonda.png');
    unmount();
    render(<RestaurantPublicView restaurant={base} />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveTextContent('LF');
  });
});
