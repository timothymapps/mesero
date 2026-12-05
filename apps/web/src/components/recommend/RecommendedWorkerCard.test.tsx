// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { RankedWorkerDto } from './types';
import { afterEach, describe, expect, it } from 'vitest';
import { RecommendedWorkerCard } from './RecommendedWorkerCard';

const worker: RankedWorkerDto = {
  userId: '00000000-0000-4000-8000-0000000000e1',
  firstName: 'Ana',
  lastInitial: 'R',
  photoUrl: null,
  positions: ['SERVER'],
  cuisineTypes: [],
  townCodes: ['SAN_JUAN'],
  ratingAvg: 4.8,
  ratingCount: 10,
  phoneVerified: true,
  availability: { windows: [{ startAt: '2027-03-05T18:00:00.000Z', endAt: '2027-03-06T06:00:00.000Z' }] },
  score: 0.71,
  reasons: ['matching.reason.available', 'matching.reason.top_rated'],
};

describe('RecommendedWorkerCard', () => {
  afterEach(() => cleanup());

  it('shows the name as first name and last initial, the rating, the position and the reason chips', () => {
    const { container } = render(<RecommendedWorkerCard worker={worker} />);
    expect(screen.getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();
    expect(container).toHaveTextContent('Calificación: 4.8 (10)');
    expect(container).toHaveTextContent('Mesero/a');
    expect(screen.getByText('Disponible')).toBeInTheDocument();
    expect(screen.getByText('Bien valorado')).toBeInTheDocument();
  });

  it('never renders contact data', () => {
    const { container } = render(<RecommendedWorkerCard worker={{ ...worker, phoneVerified: false }} />);
    const html = container.innerHTML.toLowerCase();
    for (const banned of ['teléfono', 'phone', 'correo', 'email', '@']) expect(html).not.toContain(banned);
  });
});
