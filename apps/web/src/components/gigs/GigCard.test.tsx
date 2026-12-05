// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { PostingDto } from '@mesero/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { GigCard } from './GigCard';

const gig: PostingDto = {
  id: 'gig-1',
  restaurant: {
    id: 'r1',
    name: 'La Fonda',
    slug: 'la-fonda',
    townCode: 'SAN_JUAN',
    logoUrl: null,
    ratingAvg: null,
    tipPolicy: 'POOLED',
    tipNote: 'Se reparte al cierre',
    cuisineTypes: [],
  },
  positionCode: 'SERVER',
  // 13:00 and 17:00 in Puerto Rico (UTC-4).
  startAt: '2027-03-05T17:00:00.000Z',
  endAt: '2027-03-05T21:00:00.000Z',
  hourlyRateCents: 1500,
  estimatedPayCents: 6000,
  tipPolicy: 'POOLED',
  tipNote: 'Se reparte al cierre',
  note: 'Traer camisa negra',
  status: 'OPEN',
};

describe('GigCard', () => {
  afterEach(() => cleanup());

  it('shows the rate, the estimated pay, the tip badge and the Puerto Rico time range', () => {
    const { container } = render(<GigCard gig={gig} signedIn={false} />);
    expect(screen.getByText(/\$15\.00\/hora/)).toBeInTheDocument();
    expect(screen.getByText(/Pago estimado: \$60\.00/)).toBeInTheDocument();
    expect(screen.getByText('Propinas: pozo común')).toBeInTheDocument();
    expect(container).toHaveTextContent(/1:00/);
    expect(container).toHaveTextContent(/5:00/);
    expect(screen.getByRole('link', { name: 'La Fonda' })).toHaveAttribute('href', '/r/la-fonda');
  });

  it('never renders an address, a phone number or an email', () => {
    const { container } = render(<GigCard gig={gig} signedIn={true} />);
    const html = container.innerHTML.toLowerCase();
    for (const banned of ['dirección', 'address', 'teléfono', 'phone', '@']) {
      expect(html).not.toContain(banned);
    }
    expect(html).not.toMatch(/\d{10}/);
  });

  it('shows the restaurant logo, and initials when there is none', () => {
    const withLogo = { ...gig, restaurant: { ...gig.restaurant, logoUrl: 'https://cdn.example.com/fonda.png' } };
    const { unmount } = render(<GigCard gig={withLogo} signedIn={false} />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveAttribute('src', 'https://cdn.example.com/fonda.png');
    unmount();
    render(<GigCard gig={gig} signedIn={false} />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveTextContent('LF');
  });
});
