// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PostingDto } from '@mesero/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ applyToPostingAction: vi.fn() }));
vi.mock('components/offers/worker-actions', () => ({ applyToPostingAction: mocks.applyToPostingAction, respondToOfferAction: vi.fn() }));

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
  beforeEach(() => mocks.applyToPostingAction.mockReset());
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

  it('T1816: signed in, Aplicar on the card is the apply button and submits from the card', async () => {
    mocks.applyToPostingAction.mockResolvedValue({ ok: true, key: 'applied' });
    const user = userEvent.setup();
    render(<GigCard gig={gig} signedIn={true} />);
    expect(screen.queryByRole('link', { name: 'Aplicar' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByText('Solicitud enviada.')).toBeInTheDocument();
    expect((mocks.applyToPostingAction.mock.calls[0]?.[1] as FormData).get('postingId')).toBe('gig-1');
  });

  it('T1816: busy → Aplicar is disabled on the card, with a note that names no restaurant', () => {
    render(<GigCard gig={gig} signedIn={true} busy />);
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled();
    const note = screen.getByText('Ya tienes un turno a esa hora.');
    expect(note.textContent).not.toContain('La Fonda');
    expect(mocks.applyToPostingAction).not.toHaveBeenCalled();
  });

  it('T1816: signed out, Aplicar goes to sign-in that returns to the gig', () => {
    render(<GigCard gig={gig} signedIn={false} />);
    expect(screen.queryByRole('button', { name: 'Aplicar' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Aplicar' })).toHaveAttribute('href', '/login?next=/gigs/gig-1');
  });
});
