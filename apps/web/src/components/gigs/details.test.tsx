// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { PostingDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('components/offers/worker-actions', () => ({ applyToPostingAction: vi.fn(), respondToOfferAction: vi.fn() }));

import { gigApplyAction } from './details';

const gig = { id: 'gig-1', positionCode: 'SERVER', startAt: '2027-03-05T17:00:00.000Z', endAt: '2027-03-05T21:00:00.000Z', hourlyRateCents: 1500, estimatedPayCents: 6000, tipPolicy: 'POOLED', tipNote: null, note: null, status: 'OPEN', restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null, cuisineTypes: [] } } as unknown as PostingDto;

describe('gigApplyAction (T1501)', () => {
  afterEach(() => cleanup());

  it('a signed-in worker who is busy sees a disabled Aplicar and the note', () => {
    render(<>{gigApplyAction(gig, true, true)}</>);
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled();
    expect(screen.getByText('Ya tienes un turno a esa hora.')).toBeInTheDocument();
  });

  it('a signed-in worker who is free gets an enabled Aplicar and no note', () => {
    render(<>{gigApplyAction(gig, true, false)}</>);
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeEnabled();
    expect(screen.queryByText('Ya tienes un turno a esa hora.')).toBeNull();
  });
});
