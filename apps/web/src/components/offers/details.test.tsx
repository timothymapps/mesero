// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { OfferDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./owner-actions', () => ({ respondToApplicationAction: vi.fn() }));
vi.mock('./worker-actions', () => ({ respondToOfferAction: vi.fn(), applyToPostingAction: vi.fn() }));
vi.mock('../../actions/contact', () => ({ revealPhoneAction: vi.fn() }));

import { DetailsBrowser } from 'components/common/DetailsBrowser';
import { offerDetailEntry } from './details';
import { RestaurantOfferCard } from './OfferCards';

function offer(id: string, postingId: string, over: Partial<OfferDto> = {}): OfferDto {
  return {
    id,
    postingId,
    kind: 'APPLICATION',
    restaurantId: 'r1',
    workerUserId: `u-${id}`,
    status: 'APPLIED',
    hourlyRateCents: 1800,
    tipPolicy: 'POOLED',
    message: null,
    expiresAt: '2027-03-05T20:00:00.000Z',
    worker: {
      userId: `u-${id}`,
      firstName: `Nombre${id}`,
      lastInitial: 'R',
      photoUrl: null,
      galleryUrls: [],
      positions: ['COOK'],
      cuisineTypes: [],
      ratingAvg: null,
      ratingCount: 0,
    },
    match: null,
    job: null,
    ...over,
  };
}

describe('offerDetailEntry: applicants on /offers (T1702)', () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
  });

  it('each applicant card gets "Ver detalles"; the sheet moves through the same posting and offers Aceptar only when the card does', async () => {
    const user = userEvent.setup();
    const offers = [offer('1', 'p1'), offer('2', 'p2'), offer('3', 'p1', { status: 'DECLINED' })];
    window.history.replaceState(null, '', '/offers/r1');
    render(
      <DetailsBrowser entries={offers.map((o) => offerDetailEntry(o, 'r1'))}>
        {offers.map((o) => (
          <RestaurantOfferCard key={o.id} offer={o} restaurantId="r1" />
        ))}
      </DetailsBrowser>,
    );
    expect(screen.getAllByRole('button', { name: /^Ver detalles de / })).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Ver detalles de Nombre1 R.' }));
    let dialog = screen.getByRole('dialog', { name: 'Nombre1 R.' });
    expect(within(dialog).getByText('1 de 2')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Aceptar' })).toBeInTheDocument();
    expect(within(dialog).getByText('Nuevo')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }));
    dialog = screen.getByRole('dialog', { name: 'Nombre3 R.' });
    expect(window.location.search).toBe('?detalle=3');
    expect(within(dialog).queryByRole('button', { name: 'Aceptar' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });
});

describe('offerDetailEntry: the worker bio on the applicant sheet (T1705)', () => {
  afterEach(() => cleanup());

  it('shows the applicant "Sobre mí" from the worker summary', () => {
    const base = offer('9', 'p1');
    const entry = offerDetailEntry({ ...base, worker: { ...base.worker!, bio: 'Veinte años en cocina criolla.' } }, 'r1');
    render(<>{entry.content}</>);
    expect(screen.getByText('Veinte años en cocina criolla.')).toBeInTheDocument();
  });
});
