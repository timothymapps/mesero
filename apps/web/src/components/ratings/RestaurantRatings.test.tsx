// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { MatchDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { RestaurantRatings } from './RestaurantRatings';

vi.mock('./actions', () => ({
  rateMatchAsWorker: vi.fn(),
  rateMatchAsRestaurant: vi.fn(),
  blockRestaurantAsWorker: vi.fn(),
  blockWorkerAsRestaurant: vi.fn(),
  reportRestaurantAsWorker: vi.fn(),
  reportWorkerAsRestaurant: vi.fn(),
  completeMatchAsRestaurant: vi.fn(),
}));

const R = '00000000-0000-4000-8000-0000000000a1';
const W = '00000000-0000-4000-8000-0000000000e1';
const NOW = '2027-03-06T00:00:00.000Z';

function match(over: Partial<MatchDto>): MatchDto {
  return {
    id: over.id ?? '00000000-0000-4000-8000-000000000031',
    offerId: '00000000-0000-4000-8000-000000000041',
    postingId: '00000000-0000-4000-8000-000000000051',
    restaurantId: R,
    workerUserId: W,
    shiftId: '00000000-0000-4000-8000-000000000061',
    status: 'CONFIRMED',
    startAt: '2027-03-05T22:00:00.000Z',
    endAt: '2027-03-06T03:00:00.000Z',
    hourlyRateCents: 1500,
    worker: null,
    ...over,
  };
}

describe('RestaurantRatings (page states)', () => {
  afterEach(() => cleanup());

  it('shows the unavailable message when Marketplace could not be reached', () => {
    render(<RestaurantRatings restaurantId={R} matches={null} ratings={{}} now={NOW} />);
    expect(screen.getByRole('alert')).toHaveTextContent(esPR.ratings.unavailable);
  });

  it('a CONFIRMED shift whose start has passed can be marked as worked', () => {
    render(<RestaurantRatings restaurantId={R} matches={[match({ status: 'CONFIRMED' })]} ratings={{}} now={NOW} />);
    expect(screen.getByRole('button', { name: esPR.ratings.complete.button })).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('a CONFIRMED shift that has not started yet is not listed', () => {
    render(
      <RestaurantRatings restaurantId={R} matches={[match({ status: 'CONFIRMED', startAt: '2027-03-07T22:00:00.000Z' })]} ratings={{}} now={NOW} />,
    );
    expect(screen.getByText(esPR.ratings.emptyRestaurant)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: esPR.ratings.complete.button })).not.toBeInTheDocument();
  });

  it('a COMPLETED shift shows the rating form for the restaurant, the worker block and the report', () => {
    render(<RestaurantRatings restaurantId={R} matches={[match({ status: 'COMPLETED' })]} ratings={{}} now={NOW} />);
    const item = screen.getByRole('listitem');
    expect(within(item).getAllByRole('radio')).toHaveLength(5);
    expect(within(item).getByRole('button', { name: esPR.ratings.block.worker })).toBeInTheDocument();
    expect(within(item).getByLabelText(esPR.ratings.report.reason)).toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: esPR.ratings.complete.button })).not.toBeInTheDocument();
  });

  it('never shows a phone, an email or an address', () => {
    const { container } = render(<RestaurantRatings restaurantId={R} matches={[match({ status: 'COMPLETED' })]} ratings={{}} now={NOW} />);
    expect(container.textContent ?? '').not.toMatch(/@|\+1|\d{3}-\d{4}/);
  });
});

describe('RestaurantRatings applicant identity (T1101)', () => {
  afterEach(() => cleanup());

  it('shows the worker photo and "Sofía T." on a shift to mark as worked', () => {
    const worker = { userId: W, firstName: 'Sofía', lastInitial: 'T', photoUrl: 'https://blob.example.com/photos/sofia.webp', positions: ['SERVER' as const], cuisineTypes: [], ratingAvg: null, ratingCount: 0 };
    render(<RestaurantRatings restaurantId={R} matches={[match({ status: 'CONFIRMED', worker })]} ratings={{}} now={NOW} />);
    expect(screen.getByRole('img', { name: 'Sofía T.' })).toHaveAttribute('src', 'https://blob.example.com/photos/sofia.webp');
    expect(screen.getByText('Sofía T.')).toBeInTheDocument();
  });
});
