// @vitest-environment jsdom
// T1505: /offers/<restaurantId>?shift=<id> shows the "Publicar como gig" confirmation for an open schedule shift of this
// restaurant, prefilled with the last rate used for that position; another restaurant's or a staffed shift is refused.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { PostingDto, ShiftDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mp = vi.hoisted(() => ({ listPostings: vi.fn(), listOffers: vi.fn() }));
const wf = vi.hoisted(() => ({ getShift: vi.fn() }));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u-owner' })) }));
vi.mock('server/authz', () => ({
  AuthzError: class AuthzError extends Error {},
  requireMembership: vi.fn(async () => ({ membership: { role: 'OWNER', restaurantId: 'r1' } })),
  workersWithLiveGrant: vi.fn(async () => new Set()),
}));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('components/offers/shift-gig-actions', () => ({ postShiftAsGigAction: vi.fn() }));
vi.mock('components/offers/owner-actions', () => ({ createPostingAction: vi.fn(), cancelPostingAction: vi.fn(), respondToApplicationAction: vi.fn(), createOfferAction: vi.fn() }));
vi.mock('server/clients', async () => {
  const http = await import('../../../../server/clients/http');
  return {
    marketplace: () => mp,
    workforce: () => wf,
    restaurantContext: (m: unknown) => m,
    ServiceError: http.ServiceError,
    ServiceUnavailableError: http.ServiceUnavailableError,
  };
});

const { default: RestaurantOffersPage } = await import('./page');

const R = 'r1';
const S = '00000000-0000-4000-8000-0000000000f1';
const shift: ShiftDto = {
  id: S,
  restaurantId: R,
  staffId: null,
  userId: null,
  staffName: null,
  positionId: 'pos',
  positionCode: 'BUSSER',
  startAt: '2030-03-06T21:00:00.000Z',
  endAt: '2030-03-07T03:00:00.000Z',
  status: 'PUBLISHED',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
};
const posting = (positionCode: PostingDto['positionCode'], hourlyRateCents: number): PostingDto => ({
  id: `p-${positionCode}`,
  restaurant: { id: R, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null, cuisineTypes: [] },
  positionCode,
  startAt: '2027-01-05T22:00:00.000Z',
  endAt: '2027-01-06T03:00:00.000Z',
  hourlyRateCents,
  estimatedPayCents: 0,
  tipPolicy: 'POOLED',
  tipNote: null,
  note: null,
  status: 'FILLED',
});

const renderPage = async (shiftId?: string, extra: Record<string, string> = {}) =>
  render(
    await RestaurantOffersPage({
      params: Promise.resolve({ restaurantId: R }),
      searchParams: Promise.resolve(shiftId ? { shift: shiftId, ...extra } : extra),
    }),
  );

describe('offers page ?shift= (T1505)', () => {
  beforeEach(() => {
    mp.listPostings.mockResolvedValue([posting('BUSSER', 1500), posting('SERVER', 1800)]);
    mp.listOffers.mockResolvedValue([]);
    wf.getShift.mockReset();
  });
  afterEach(cleanup);

  it('an open schedule shift of this restaurant: the confirmation with position, time and the last rate for that position', async () => {
    wf.getShift.mockResolvedValue(shift);
    await renderPage(S);
    expect(wf.getShift).toHaveBeenCalledWith(expect.objectContaining({ restaurantId: R }), S);
    expect(screen.getByRole('heading', { name: esPR.gigFromShift.title })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: esPR.gigFromShift.title })).getByText('Ayudante de mesa')).toBeInTheDocument();
    const form = within(screen.getByRole('region', { name: esPR.gigFromShift.title }));
    expect(form.getByRole('textbox', { name: /Tarifa por hora/ })).toHaveValue('15.00');
  });

  it("another restaurant's shift (Workforce 404) shows the not-found notice and no form", async () => {
    const { ServiceError } = await import('../../../../server/clients/http');
    wf.getShift.mockRejectedValue(new ServiceError('workforce', 404, 'NOT_FOUND'));
    await renderPage(S);
    expect(screen.getByRole('alert')).toHaveTextContent(esPR.gigFromShift.notFound);
    expect(screen.queryByRole('heading', { name: esPR.gigFromShift.title })).toBeNull();
  });

  it('a staffed shift or a shift of another tenant in the DTO is refused', async () => {
    wf.getShift.mockResolvedValue({ ...shift, staffId: 'stf', status: 'ASSIGNED' });
    await renderPage(S);
    expect(screen.getByRole('alert')).toHaveTextContent(esPR.gigFromShift.notPostable);
    cleanup();
    wf.getShift.mockResolvedValue({ ...shift, restaurantId: 'r-other' });
    await renderPage(S);
    expect(screen.getByRole('alert')).toHaveTextContent(esPR.gigFromShift.notFound);
  });

  it('without ?shift= nothing is loaded from Workforce', async () => {
    await renderPage();
    expect(wf.getShift).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: esPR.gigFromShift.title })).toBeNull();
  });

  it('with no earlier posting for the position the rate stays empty and the browser asks for it in Spanish', async () => {
    mp.listPostings.mockResolvedValue([]);
    wf.getShift.mockResolvedValue(shift);
    await renderPage(S);
    const rate = within(screen.getByRole('region', { name: esPR.gigFromShift.title })).getByRole('textbox', { name: /Tarifa por hora/ });
    expect(rate).toHaveValue('');
    fireEvent.invalid(rate);
    expect(rate).toHaveProperty('validationMessage', esPR.offers.owner.fields.rateRequired);
  });

  it('the plain "Publicar turno" rate field also asks for the rate in Spanish', async () => {
    wf.getShift.mockReset();
    await renderPage();
    const rate = within(screen.getByRole('region', { name: esPR.offers.owner.postTitle })).getByRole('textbox', { name: /Tarifa por hora/ });
    fireEvent.invalid(rate);
    expect(rate).toHaveProperty('validationMessage', esPR.offers.owner.fields.rateRequired);
  });

  it('after a publish the page has no ?shift= and shows the success notice, never the "ya no está abierto" warning', async () => {
    await renderPage(undefined, { posted: '1' });
    expect(wf.getShift).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(esPR.gigFromShift.postedNote);
    expect(screen.queryByText(esPR.gigFromShift.notPostable)).toBeNull();
    expect(screen.queryByRole('heading', { name: esPR.gigFromShift.title })).toBeNull();
  });
});
