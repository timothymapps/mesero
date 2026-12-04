// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RatingDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { MatchRatingForm } from './MatchRatingForm';

const mocks = vi.hoisted(() => ({ rateMatchAsWorker: vi.fn(), rateMatchAsRestaurant: vi.fn() }));
vi.mock('./actions', () => ({ rateMatchAsWorker: mocks.rateMatchAsWorker, rateMatchAsRestaurant: mocks.rateMatchAsRestaurant }));

const C = esPR.ratings.rating;
const MATCH = '00000000-0000-4000-8000-000000000031';
const R = '00000000-0000-4000-8000-0000000000a1';

const EXISTING: RatingDto = {
  id: '00000000-0000-4000-8000-0000000000b1',
  matchId: MATCH,
  raterRole: 'WORKER',
  stars: 3,
  comment: null,
  createdAt: '2027-03-06T04:00:00.000Z',
};

describe('MatchRatingForm', () => {
  beforeEach(() => {
    mocks.rateMatchAsWorker.mockReset().mockResolvedValue({ ok: true });
    mocks.rateMatchAsRestaurant.mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => cleanup());

  it('offers five star options and does not submit until one is chosen', () => {
    render(<MatchRatingForm side="worker" restaurantId={R} matchId={MATCH} existing={null} />);
    const options = screen.getAllByRole('radio');
    expect(options).toHaveLength(5);
    expect(options.map((o) => o.getAttribute('value'))).toEqual(['1', '2', '3', '4', '5']);
    expect(screen.getByRole('button', { name: C.submit })).toBeDisabled();
  });

  it('submits the chosen stars and the comment as the worker side', async () => {
    const user = userEvent.setup();
    render(<MatchRatingForm side="worker" restaurantId={R} matchId={MATCH} existing={null} />);
    await user.click(screen.getByLabelText(C.s4));
    await user.type(screen.getByLabelText(C.comment), '  Muy puntual  ');
    await user.click(screen.getByRole('button', { name: C.submit }));
    await waitFor(() => expect(mocks.rateMatchAsWorker).toHaveBeenCalledWith({ matchId: MATCH, stars: 4, comment: 'Muy puntual' }));
    expect(mocks.rateMatchAsRestaurant).not.toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent(C.saved);
  });

  it('the restaurant side sends its restaurant with the rating', async () => {
    const user = userEvent.setup();
    render(<MatchRatingForm side="restaurant" restaurantId={R} matchId={MATCH} existing={null} />);
    await user.click(screen.getByLabelText(C.s5));
    await user.click(screen.getByRole('button', { name: C.submit }));
    await waitFor(() =>
      expect(mocks.rateMatchAsRestaurant).toHaveBeenCalledWith({ restaurantId: R, matchId: MATCH, stars: 5, comment: undefined }),
    );
  });

  it('shows the Spanish message when the action fails', async () => {
    mocks.rateMatchAsWorker.mockResolvedValue({ ok: false, message: esPR.ratings.errors.conflict });
    const user = userEvent.setup();
    render(<MatchRatingForm side="worker" restaurantId={R} matchId={MATCH} existing={null} />);
    await user.click(screen.getByLabelText(C.s2));
    await user.click(screen.getByRole('button', { name: C.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya no se puede calificar este turno.');
  });

  it('once rated, shows the summary with the stars and no form', () => {
    render(<MatchRatingForm side="worker" restaurantId={R} matchId={MATCH} existing={EXISTING} />);
    expect(screen.getByText(C.alreadyRated)).toBeInTheDocument();
    expect(screen.getByText(C.yourRating.replace('{stars}', '3'))).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });
});
