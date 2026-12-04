// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { RankedPostingDto } from './types';
import { afterEach, describe, expect, it } from 'vitest';
import { RecommendedPostingCard } from './RecommendedPostingCard';

const posting: RankedPostingDto = {
  id: 'gig-1',
  restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null },
  positionCode: 'SERVER',
  // 13:00 and 17:00 in Puerto Rico (UTC-4).
  startAt: '2027-03-05T17:00:00.000Z',
  endAt: '2027-03-05T21:00:00.000Z',
  hourlyRateCents: 1500,
  estimatedPayCents: 6000,
  tipPolicy: 'POOLED',
  tipNote: null,
  note: null,
  status: 'OPEN',
  score: 0.6,
  reasons: ['matching.reason.available', 'matching.reason.preferred_day'],
};

describe('RecommendedPostingCard', () => {
  afterEach(() => cleanup());

  it('shows the position, restaurant, time, rate, tip badge and reasons, and links to the gig', () => {
    const { container } = render(<RecommendedPostingCard posting={posting} />);
    expect(screen.getByRole('heading', { name: 'Mesero/a' })).toBeInTheDocument();
    expect(container).toHaveTextContent('La Fonda · San Juan');
    expect(container).toHaveTextContent(/1:00/);
    expect(screen.getByText('$15.00/hora')).toBeInTheDocument();
    expect(screen.getByText('Propinas: pozo común')).toBeInTheDocument();
    expect(screen.getByText('Día preferido')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver trabajo' })).toHaveAttribute('href', '/gigs/gig-1');
  });

  it('shows the restaurant logo, and initials when there is none', () => {
    const withLogo = { ...posting, restaurant: { ...posting.restaurant, logoUrl: 'https://cdn.example.com/fonda.png' } };
    const { unmount } = render(<RecommendedPostingCard posting={withLogo} />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveAttribute('src', 'https://cdn.example.com/fonda.png');
    unmount();
    render(<RecommendedPostingCard posting={posting} />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveTextContent('LF');
  });
});
