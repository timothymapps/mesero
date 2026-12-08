// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CuisineType, type PostingDto, type WorkerCardDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GigCard } from 'components/gigs/GigCard';
import { WorkerCard } from 'components/find-staff/WorkerCard';
import { CUISINE_CODES, CUISINE_LABELS, CuisineChips } from './CuisineChips';
import { WorkerIdentity } from './WorkerIdentity';

vi.mock('components/offers/owner-actions', () => ({ createOfferAction: vi.fn() }));
// GigCard's signed-in apply button (T1816) imports the worker action; not under test here.
vi.mock('components/offers/worker-actions', () => ({ applyToPostingAction: vi.fn(), respondToOfferAction: vi.fn() }));

const C = esPR.common.cuisine;

describe('CuisineChips (T1700)', () => {
  afterEach(() => cleanup());

  it('labels every CuisineType in Spanish, in contract order', () => {
    expect(CUISINE_CODES).toEqual(CuisineType.options);
    expect(CUISINE_LABELS.PARRILLA).toBe('Parrilla / asador');
  });

  it('shows up to two chips with no "+N" when there are two or fewer', () => {
    render(<CuisineChips cuisineTypes={['CRIOLLA', 'MARISCOS']} />);
    const list = screen.getByRole('list', { name: C.label });
    expect(Array.from(list.querySelectorAll('li')).map((li) => li.textContent)).toEqual(['Comida criolla', 'Mariscos']);
  });

  it('shows the first two and "+N" for the rest, with the rest named for screen readers', () => {
    render(<CuisineChips cuisineTypes={['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION']} />);
    const items = Array.from(screen.getByRole('list', { name: C.label }).querySelectorAll('li'));
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Comida criolla');
    expect(items[1]).toHaveTextContent('Mariscos');
    expect(items[2]).toHaveTextContent('+2');
    expect(items[2]).toHaveTextContent('2 tipos de cocina más');
    expect(items[2]).toHaveAttribute('title', 'Bar y coctelería, Fusión');
  });

  it('renders nothing for an empty or missing list (an older service)', () => {
    const { container } = render(
      <>
        <CuisineChips cuisineTypes={[]} />
        <CuisineChips />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('applicant cards (WorkerIdentity) and Buscar personal cards show the chips', () => {
    const worker: WorkerCardDto = {
      userId: 'u1', firstName: 'Ana', lastInitial: 'R', photoUrl: null, positions: ['SERVER'], cuisineTypes: ['TIPICA', 'BAR', 'ELEGANTE'],
      townCodes: ['PONCE'], ratingAvg: null, ratingCount: 0, phoneVerified: false,
    };
    render(<WorkerIdentity worker={worker} />);
    render(<WorkerCard worker={worker} />);
    const lists = screen.getAllByRole('list', { name: C.label });
    expect(lists).toHaveLength(2);
    for (const list of lists) expect(list).toHaveTextContent(/Comida típica.*Bar y coctelería.*\+1/);
  });

  it('gig cards show the restaurant cuisines', () => {
    const gig: PostingDto = {
      id: 'g1',
      restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'NONE', tipNote: null, cuisineTypes: ['MARISCOS'] },
      positionCode: 'COOK', startAt: '2027-03-05T17:00:00.000Z', endAt: '2027-03-05T21:00:00.000Z', hourlyRateCents: 1500,
      estimatedPayCents: 6000, tipPolicy: 'NONE', tipNote: null, note: null, status: 'OPEN',
    };
    render(<GigCard gig={gig} signedIn />);
    expect(screen.getByRole('list', { name: C.label })).toHaveTextContent('Mariscos');
  });
});
