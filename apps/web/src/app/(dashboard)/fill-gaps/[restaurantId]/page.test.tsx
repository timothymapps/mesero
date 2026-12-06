// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { PostingDto } from '@mesero/contracts';
import type { RankedWorkerDto } from '../../../../components/recommend/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FillGapsPage from './page';

const client = vi.hoisted(() => ({ listPostings: vi.fn(), recommendGaps: vi.fn() }));
const wf = vi.hoisted(() => ({ listShifts: vi.fn() }));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u-owner', name: 'Owner' })) }));
vi.mock('../../../../server/authz', () => ({
  AuthzError: class AuthzError extends Error {},
  requireMembership: vi.fn(async () => ({ membership: { role: 'OWNER', restaurantId: 'r1' } })),
}));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('../../../../server/clients', async () => {
  const http = await import('../../../../server/clients/http');
  return {
    marketplace: () => client,
    workforce: () => wf,
    restaurantContext: (m: unknown) => m,
    ServiceError: http.ServiceError,
    ServiceUnavailableError: http.ServiceUnavailableError,
  };
});

const R = 'r1';
const posting = (id: string, startAt: string): PostingDto => ({
  id,
  restaurant: { id: R, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null, cuisineTypes: [] },
  positionCode: 'SERVER',
  startAt,
  endAt: '2027-12-06T03:00:00.000Z',
  hourlyRateCents: 1500,
  estimatedPayCents: 6000,
  tipPolicy: 'POOLED',
  tipNote: null,
  note: null,
  status: 'OPEN',
});
const FIRST = posting('p-first', '2027-12-05T22:00:00.000Z');
const SECOND = posting('p-second', '2027-12-06T22:00:00.000Z');
const PAST = posting('p-past', '2020-01-01T22:00:00.000Z');

const WORKER: RankedWorkerDto = {
  userId: 'w1',
  firstName: 'Ana',
  lastInitial: 'R',
  photoUrl: null,
  positions: ['SERVER'],
  cuisineTypes: [],
  townCodes: ['SAN_JUAN'],
  ratingAvg: null,
  ratingCount: 0,
  phoneVerified: true,
  score: 0.5,
  reasons: ['matching.reason.available'],
};

async function renderPage(query: Record<string, string> = {}) {
  const ui = await FillGapsPage({ params: Promise.resolve({ restaurantId: R }), searchParams: Promise.resolve(query) });
  return render(ui);
}

describe('fill-gaps page', () => {
  beforeEach(() => {
    // "Future" postings are the 2027-12 fixtures above: pin today to 1 Dec 2027 so they stay upcoming (restored below).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-12-01T12:00:00.000Z'));
    client.listPostings.mockReset();
    client.recommendGaps.mockReset();
    wf.listShifts.mockReset();
    wf.listShifts.mockResolvedValue({ items: [], nextCursor: null });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('ranks the first open future posting by default and shows the workers with reason chips', async () => {
    client.listPostings.mockResolvedValue([PAST, FIRST, SECOND]);
    client.recommendGaps.mockResolvedValue([WORKER]);
    await renderPage();
    expect(client.recommendGaps).toHaveBeenCalledWith(expect.anything(), 'p-first');
    expect(screen.getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();
    expect(screen.getByText('Disponible')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /lunes, 6 de diciembre/ })).toHaveAttribute('href', '/fill-gaps/r1?posting=p-second');
    expect(screen.queryByText(/2020/)).toBeNull();
  });

  it('?posting=<id> selects that posting', async () => {
    client.listPostings.mockResolvedValue([FIRST, SECOND]);
    client.recommendGaps.mockResolvedValue([]);
    await renderPage({ posting: 'p-second' });
    expect(client.recommendGaps).toHaveBeenCalledWith(expect.anything(), 'p-second');
  });

  it('no workers → the empty message', async () => {
    client.listPostings.mockResolvedValue([FIRST]);
    client.recommendGaps.mockResolvedValue([]);
    await renderPage();
    expect(screen.getByText('No encontramos personas disponibles para este turno.')).toBeInTheDocument();
  });

  it('Calendar unavailable (503 UNAVAILABLE) → the try-again message, never a list of people', async () => {
    const { ServiceError } = await import('../../../../server/clients/http');
    client.listPostings.mockResolvedValue([FIRST]);
    client.recommendGaps.mockRejectedValue(new ServiceError('marketplace', 503, 'UNAVAILABLE'));
    await renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos revisar la disponibilidad ahora. Intenta de nuevo en unos minutos.');
    expect(screen.queryByRole('heading', { name: 'Ana R.' })).toBeNull();
  });

  it('no open postings → the no-postings message', async () => {
    client.listPostings.mockResolvedValue([PAST]);
    await renderPage();
    expect(screen.getByText('No tienes turnos abiertos para cubrir.')).toBeInTheDocument();
    expect(client.recommendGaps).not.toHaveBeenCalled();
  });

  it('T1505: open schedule shifts not posted yet are listed with "Publicar como gig"; staffed, GIG and other-restaurant ones are not', async () => {
    client.listPostings.mockResolvedValue([]);
    const base = { restaurantId: R, staffId: null, userId: null, staffName: null, positionId: 'pos', positionCode: 'BUSSER' as const, startAt: '2030-01-05T21:00:00.000Z', endAt: '2030-01-06T03:00:00.000Z', status: 'PUBLISHED' as const, source: 'SCHEDULE' as const, hourlyRateCents: null, note: null, version: 1 };
    wf.listShifts.mockResolvedValue({
      items: [
        { ...base, id: '00000000-0000-4000-8000-0000000000f1' },
        { ...base, id: '00000000-0000-4000-8000-0000000000f2', source: 'GIG', hourlyRateCents: 1500 },
        { ...base, id: '00000000-0000-4000-8000-0000000000f3', restaurantId: 'r-other' },
      ],
      nextCursor: null,
    });
    await renderPage();
    expect(wf.listShifts).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ restaurantId: R, open: true }));
    const links = screen.getAllByRole('link', { name: 'Publicar como gig' });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/offers/r1?shift=00000000-0000-4000-8000-0000000000f1']);
  });

  it('T1505: a Workforce failure only hides the open shifts list', async () => {
    const { ServiceUnavailableError } = await import('../../../../server/clients/http');
    client.listPostings.mockResolvedValue([FIRST]);
    client.recommendGaps.mockResolvedValue([WORKER]);
    wf.listShifts.mockRejectedValue(new ServiceUnavailableError('workforce', 'timeout'));
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Publicar como gig' })).toBeNull();
  });

  it('a non-member (AuthzError) gets notFound', async () => {
    const authz = await import('../../../../server/authz');
    vi.mocked(authz.requireMembership).mockRejectedValueOnce(new authz.AuthzError('FORBIDDEN'));
    await expect(renderPage()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
