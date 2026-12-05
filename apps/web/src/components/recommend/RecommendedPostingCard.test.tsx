// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { MismatchPrefs } from './mismatches';
import type { RankedPostingDto } from './types';
import { afterEach, describe, expect, it } from 'vitest';
import { RecommendedPostingCard } from './RecommendedPostingCard';

const posting: RankedPostingDto = {
  id: 'gig-1',
  restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null, cuisineTypes: [] },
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
  mismatches: [],
};

const prefs: MismatchPrefs = { positions: ['SERVER'], townCodes: ['SAN_JUAN'], minHourlyCents: 1500, minShiftMinutes: null, maxShiftMinutes: 240, maxHoursPerWeek: 8 };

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

  it('a gig within preferences has no "Fuera de tus preferencias" chip', () => {
    render(<RecommendedPostingCard posting={posting} prefs={prefs} />);
    expect(screen.queryByText('Fuera de tus preferencias')).not.toBeInTheDocument();
  });

  it('T1306: a gig outside preferences shows the chip and one line per mismatch, with the numbers', () => {
    const outside: RankedPostingDto = {
      ...posting,
      positionCode: 'COOK',
      restaurant: { ...posting.restaurant, townCode: 'PONCE' },
      // Sunday 11:00–21:00 in Puerto Rico: 10 h.
      startAt: '2027-03-07T15:00:00.000Z',
      endAt: '2027-03-08T01:00:00.000Z',
      hourlyRateCents: 1200,
      mismatches: [
        'matching.mismatch.position',
        'matching.mismatch.town',
        'matching.mismatch.rate',
        'matching.mismatch.shift_length',
        'matching.mismatch.schedule',
        'matching.mismatch.hours_cap',
        'matching.mismatch.made_up',
      ],
    };
    render(<RecommendedPostingCard posting={outside} prefs={prefs} />);
    expect(screen.getByText('Fuera de tus preferencias')).toBeInTheDocument();
    const lines = screen.getAllByRole('listitem').map((li) => li.textContent);
    const list = screen.getByRole('list', { name: 'Por qué está fuera de tus preferencias' });
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Cocinero/a no es uno de tus puestos',
      'Ponce no está en tus pueblos',
      'Paga $12.00/h; tu mínimo es $15.00/h',
      '10 h; tu turno máximo es 4 h',
      expect.stringMatching(/^Domingo 11:00 a\. m\.; fuera de tu horario$/),
      '10 h; tu máximo semanal es 8 h',
    ]);
    // "Disponible" would contradict "fuera de tu horario".
    expect(lines).not.toContain('Disponible');
    expect(screen.getByText('Día preferido')).toBeInTheDocument();
  });

  it('without the profile each mismatch falls back to its short label', () => {
    render(<RecommendedPostingCard posting={{ ...posting, mismatches: ['matching.mismatch.rate', 'matching.mismatch.hours_cap'] }} />);
    expect(screen.getByText('Fuera de tus preferencias')).toBeInTheDocument();
    expect(screen.getByText('Paga menos que tu mínimo')).toBeInTheDocument();
    expect(screen.getByText('Pasa tu máximo de horas por semana')).toBeInTheDocument();
    expect(screen.getByText('Disponible')).toBeInTheDocument();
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
