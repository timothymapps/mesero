// @vitest-environment jsdom
// T1505: booked gigs in Mis turnos. The loader keeps the worker's own CONFIRMED matches that have not ended and start in
// the window, names the restaurant and asks revealLocation per restaurant; the list shows the "Gig" badge, the name and
// "Cómo llegar" only when revealLocation returned a location.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const h = vi.hoisted(() => ({ listMatches: vi.fn(), findMany: vi.fn(), revealLocation: vi.fn() }));
vi.mock('server/clients', () => ({
  marketplace: () => ({ listMatches: h.listMatches }),
  workerContext: (userId: string) => ({ userId, scopes: ['matches:read'] }),
}));
vi.mock('lib/db', () => ({ db: () => ({ restaurant: { findMany: h.findMany } }) }));
vi.mock('server/authz', () => ({ revealLocation: h.revealLocation }));

const { loadMyGigShifts } = await import('./gig-shifts');
const { GigShiftList } = await import('../../components/me/GigShiftList');

const W = 'u-diego';
const NOW = new Date('2027-03-01T12:00:00.000Z');
const match = (id: string, restaurantId: string, startAt: string, endAt: string, over: Record<string, unknown> = {}) => ({
  id,
  offerId: `o-${id}`,
  postingId: `p-${id}`,
  restaurantId,
  workerUserId: W,
  shiftId: `s-${id}`,
  status: 'CONFIRMED',
  startAt,
  endAt,
  hourlyRateCents: 1500,
  positionCode: 'BUSSER',
  worker: null,
  ...over,
});

describe('Mis turnos gigs (T1505)', () => {
  beforeEach(() => {
    h.listMatches.mockReset();
    h.findMany.mockResolvedValue([{ id: 'r1', name: 'La Placita' }]);
    h.revealLocation.mockImplementation(async (id: string) => (id === 'r1' ? { townCode: 'SAN_JUAN', addressLine: 'Calle Falsa 123', addressLine2: null, zipCode: '00901', latitude: null, longitude: null } : null));
  });
  afterEach(cleanup);

  it('keeps upcoming CONFIRMED gigs of this worker in the window, sorted, with the restaurant name and location', async () => {
    h.listMatches.mockResolvedValue([
      match('later', 'r1', '2027-03-06T21:00:00.000Z', '2027-03-07T03:00:00.000Z'),
      match('ended', 'r1', '2027-02-27T21:00:00.000Z', '2027-02-28T03:00:00.000Z'),
      match('far', 'r1', '2027-04-01T21:00:00.000Z', '2027-04-02T03:00:00.000Z'),
      match('other', 'r1', '2027-03-04T21:00:00.000Z', '2027-03-05T03:00:00.000Z', { workerUserId: 'u-someone' }),
      match('soon', 'r1', '2027-03-02T21:00:00.000Z', '2027-03-03T03:00:00.000Z'),
    ]);
    const rows = await loadMyGigShifts(W, NOW, 14);
    expect(h.listMatches).toHaveBeenCalledWith({ userId: W, scopes: ['matches:read'] }, { role: 'worker', status: 'CONFIRMED' });
    expect(rows.map((r) => r.matchId)).toEqual(['soon', 'later']);
    expect(rows[0]).toMatchObject({ restaurantName: 'La Placita', positionCode: 'BUSSER', location: { addressLine: 'Calle Falsa 123' } });
    expect(h.revealLocation).toHaveBeenCalledTimes(1);
  });

  it('no gigs: nothing is read from Core', async () => {
    h.listMatches.mockResolvedValue([]);
    expect(await loadMyGigShifts(W, NOW, 14)).toEqual([]);
    expect(h.findMany).not.toHaveBeenCalled();
  });

  it('the list shows the Gig badge, the restaurant and "Cómo llegar" only where allowed', () => {
    render(
      <GigShiftList
        failed={false}
        gigs={[
          { matchId: 'a', restaurantId: 'r1', restaurantName: 'La Placita', startAt: '2027-03-06T21:00:00.000Z', endAt: '2027-03-07T03:00:00.000Z', positionCode: 'BUSSER', location: { townCode: 'SAN_JUAN', addressLine: 'Calle Falsa 123', addressLine2: null, zipCode: '00901', latitude: null, longitude: null } },
          { matchId: 'b', restaurantId: 'r2', restaurantName: 'El Fogón', startAt: '2027-03-08T21:00:00.000Z', endAt: '2027-03-09T03:00:00.000Z', positionCode: null, location: null },
        ]}
      />,
    );
    expect(screen.getByRole('heading', { name: esPR.myGigs.title })).toBeInTheDocument();
    expect(screen.getAllByText(esPR.myGigs.badge)).toHaveLength(2);
    expect(screen.getByText('La Placita')).toBeInTheDocument();
    expect(screen.getByText('El Fogón')).toBeInTheDocument();
    expect(screen.getAllByText(esPR.location.worker.title)).toHaveLength(1);
  });

  it('a Marketplace failure shows the notice; no gigs and no failure renders nothing', () => {
    const { container } = render(<GigShiftList failed={false} gigs={[]} />);
    expect(container).toBeEmptyDOMElement();
    cleanup();
    render(<GigShiftList failed gigs={[]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(esPR.myGigs.loadError);
  });
});
