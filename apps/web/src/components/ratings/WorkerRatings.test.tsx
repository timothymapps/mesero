// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { MatchDto, RatingDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { WorkerRatings } from './WorkerRatings';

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
const MATCH: MatchDto = {
  id: '00000000-0000-4000-8000-000000000031',
  offerId: '00000000-0000-4000-8000-000000000041',
  postingId: '00000000-0000-4000-8000-000000000051',
  restaurantId: R,
  workerUserId: W,
  shiftId: '00000000-0000-4000-8000-000000000061',
  status: 'COMPLETED',
  startAt: '2027-03-05T22:00:00.000Z',
  endAt: '2027-03-06T03:00:00.000Z',
  hourlyRateCents: 1500,
  worker: null,
};

describe('WorkerRatings (page states)', () => {
  afterEach(() => cleanup());

  it('shows the unavailable message when Marketplace could not be reached', () => {
    render(<WorkerRatings matches={null} ratings={{}} />);
    expect(screen.getByRole('alert')).toHaveTextContent(esPR.ratings.unavailable);
  });

  it('shows the empty message when there are no completed shifts', () => {
    render(<WorkerRatings matches={[]} ratings={{}} />);
    expect(screen.getByText(esPR.ratings.empty)).toBeInTheDocument();
  });

  it('E-T1304: the rating card names the restaurant with the day and time in Puerto Rico', () => {
    render(<WorkerRatings matches={[MATCH]} ratings={{}} restaurantNames={{ [R]: 'La Placita' }} />);
    const item = screen.getByRole('listitem');
    expect(within(item).getByText('La Placita · viernes, 5 de marzo, 6:00 p. m.')).toBeInTheDocument();
    expect(within(item).queryByText(/Turno:/)).toBeNull();
  });

  it('lists each completed shift with the rating form, the block and the report; falls back to the shift time without a name', () => {
    render(<WorkerRatings matches={[MATCH]} ratings={{}} />);
    const item = screen.getByRole('listitem');
    expect(within(item).getByText(/Turno:/)).toBeInTheDocument();
    expect(within(item).getAllByRole('radio')).toHaveLength(5);
    expect(within(item).getByRole('button', { name: esPR.ratings.block.restaurant })).toBeInTheDocument();
    expect(within(item).getByLabelText(esPR.ratings.report.reason)).toBeInTheDocument();
  });

  it('a shift the worker already rated shows the summary instead of the form', () => {
    const rating: RatingDto = {
      id: '00000000-0000-4000-8000-0000000000b1',
      matchId: MATCH.id,
      raterRole: 'WORKER',
      stars: 4,
      comment: null,
      createdAt: '2027-03-06T04:00:00.000Z',
    };
    render(<WorkerRatings matches={[MATCH]} ratings={{ [MATCH.id]: rating }} />);
    expect(screen.getByText(esPR.ratings.rating.alreadyRated)).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('never shows a phone, an email or an address', () => {
    const { container } = render(<WorkerRatings matches={[MATCH]} ratings={{}} />);
    expect(container.textContent ?? '').not.toMatch(/@|\+1|\d{3}-\d{4}/);
  });
});
