// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { PostingDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gigDetailEntry } from './details';

vi.mock('components/offers/ApplyButton', () => ({ ApplyButton: () => null }));

const gig = (restaurant: Partial<PostingDto['restaurant']> = {}): PostingDto => ({
  id: 'p1',
  restaurant: {
    id: 'r1',
    name: 'La Placita',
    slug: 'la-placita',
    townCode: 'SAN_JUAN',
    logoUrl: null,
    ratingAvg: null,
    tipPolicy: 'POOLED',
    tipNote: null,
    cuisineTypes: [],
    ...restaurant,
  },
  positionCode: 'SERVER',
  startAt: '2027-12-05T22:00:00.000Z',
  endAt: '2027-12-06T02:00:00.000Z',
  hourlyRateCents: 1500,
  estimatedPayCents: 6000,
  tipPolicy: 'POOLED',
  tipNote: null,
  note: null,
  status: 'OPEN',
});

describe('gigDetailEntry: the restaurant description on the sheet (T1705)', () => {
  afterEach(() => cleanup());

  it('shows the public restaurant description, signed out too', () => {
    const entry = gigDetailEntry(gig({ description: 'Cocina criolla desde 1990.' }), false);
    render(<>{entry.content}</>);
    expect(screen.getByText('Cocina criolla desde 1990.')).toBeInTheDocument();
  });

  it('shows no description section when the restaurant has none', () => {
    const entry = gigDetailEntry(gig({ description: null }), false);
    render(<>{entry.content}</>);
    expect(screen.queryByText('Cocina criolla desde 1990.')).toBeNull();
  });
});
