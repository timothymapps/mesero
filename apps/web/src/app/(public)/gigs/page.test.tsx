// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { PostingDto } from '@mesero/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
  result: { ok: true, data: [] } as { ok: true; data: unknown[] } | { ok: false; code: string },
}));

const listGigs = vi.hoisted(() => vi.fn(async (_query: unknown, _opts?: unknown) => state.result));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.9' }),
}));

vi.mock('lib/session', () => ({ getSession: async () => state.user }));

vi.mock('../../../server/clients/gigs', async (importOriginal) => ({ visitorIpOf: (await importOriginal<typeof import('../../../server/clients/gigs')>()).visitorIpOf, listGigs }));

// T1816: the board asks Marketplace once per gig for the signed-in worker (same check as /gigs/[id]). g1 overlaps a shift.
const applyCheck = vi.hoisted(() => vi.fn(async (_ctx: unknown, postingId: string) => ({ busy: postingId === 'g1' })));
vi.mock('server/clients', () => ({
  marketplace: () => ({ applyCheck }),
  workerContext: (userId: string) => ({ userId }),
}));

import GigsPage, { metadata } from './page';

function gig(id: string, tipPolicy: PostingDto['tipPolicy']): PostingDto {
  return {
    id,
    restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy, tipNote: null, cuisineTypes: [] },
    positionCode: 'SERVER',
    startAt: '2027-03-05T17:00:00.000Z',
    endAt: '2027-03-05T21:00:00.000Z',
    hourlyRateCents: 1500,
    estimatedPayCents: 6000,
    tipPolicy,
    tipNote: null,
    note: null,
    status: 'OPEN',
  };
}

const render_ = async (sp: Record<string, string | string[]> = {}) => {
  const element = await GigsPage({ searchParams: Promise.resolve(sp) });
  return render(element);
};

describe('/gigs page', () => {
  beforeEach(() => {
    state.user = null;
    state.result = { ok: true, data: [] };
    listGigs.mockClear();
  });
  afterEach(() => cleanup());

  it('is indexable (no robots noindex)', () => {
    expect(metadata.title).toBe('Pizarra de trabajos');
    expect(metadata.robots).toBeUndefined();
  });

  it('links Aplicar to sign-in that returns to the gig when signed out', async () => {
    state.result = { ok: true, data: [gig('g1', 'POOLED')] };
    await render_();
    expect(screen.getByRole('link', { name: 'Aplicar' })).toHaveAttribute('href', '/login?next=/gigs/g1');
  });

  it('T1816: signed in, Aplicar on the card is the apply button (no hop to the gig page)', async () => {
    state.user = { id: 'u1', name: 'Ana', phoneVerified: true, isPlatformAdmin: false };
    state.result = { ok: true, data: [gig('g2', 'POOLED')] };
    await render_();
    expect(screen.queryByRole('link', { name: 'Aplicar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeEnabled();
  });

  it('T1816: an overlapping gig shows busy on the card and in the sheet; a free gig does not', async () => {
    state.user = { id: 'u1', name: 'Ana', phoneVerified: true, isPlatformAdmin: false };
    state.result = { ok: true, data: [gig('g1', 'POOLED'), gig('g2', 'NONE')] };
    window.history.replaceState(null, '', '/gigs?detalle=g1');
    await render_({ detalle: 'g1' });
    expect(applyCheck).toHaveBeenCalledWith({ userId: 'u1' }, 'g1');
    expect(applyCheck).toHaveBeenCalledWith({ userId: 'u1' }, 'g2');
    // The page behind the open sheet is aria-hidden, hence hidden: true.
    const list = screen.getByRole('list', { hidden: true });
    const [busyCard, freeCard] = within(list).getAllByRole('button', { name: 'Aplicar', hidden: true });
    expect(busyCard).toBeDisabled();
    expect(freeCard).toBeEnabled();
    expect(within(list).getAllByText('Ya tienes un turno a esa hora.')).toHaveLength(1);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Aplicar' })).toBeDisabled();
    expect(within(dialog).getByText('Ya tienes un turno a esa hora.')).toBeInTheDocument();
    window.history.replaceState(null, '', '/');
  });

  it('T1816: a failed busy check does not block Aplicar (the server still checks)', async () => {
    state.user = { id: 'u1', name: 'Ana', phoneVerified: true, isPlatformAdmin: false };
    state.result = { ok: true, data: [gig('g1', 'POOLED')] };
    applyCheck.mockRejectedValueOnce(new Error('marketplace down'));
    await render_();
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeEnabled();
    expect(screen.queryByText('Ya tienes un turno a esa hora.')).toBeNull();
  });

  it('T1816: signed out, the board does not check busy', async () => {
    state.result = { ok: true, data: [gig('g1', 'POOLED')] };
    applyCheck.mockClear();
    await render_();
    expect(applyCheck).not.toHaveBeenCalled();
  });

  it('shows the tip sentence once on the page', async () => {
    state.result = { ok: true, data: [gig('g1', 'POOLED'), gig('g2', 'NONE')] };
    await render_();
    expect(screen.getAllByText('Las propinas se manejan fuera de la app.')).toHaveLength(1);
  });

  it('applies the tip filter in the page, not in the request', async () => {
    state.result = { ok: true, data: [gig('g1', 'POOLED'), gig('g2', 'NONE')] };
    await render_({ tips: 'NONE' });
    expect(listGigs).toHaveBeenCalledWith({}, { clientIp: '198.51.100.9' });
    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('link', { name: 'Aplicar' })).toHaveLength(1);
    expect(within(list).getByText('Sin propinas')).toBeInTheDocument();
    expect(within(list).queryByText('Propinas: pozo común')).toBeNull();
  });

  it('converts the date and the minimum rate into the query, and ignores invalid filters', async () => {
    await render_({ date: '2027-03-05', minRate: '15.50', position: 'PIRATE', town: 'SAN_JUAN' });
    expect(listGigs).toHaveBeenCalledWith(
      {
        townCode: 'SAN_JUAN',
        from: '2027-03-05T04:00:00.000Z',
        to: '2027-03-06T04:00:00.000Z',
        minRateCents: 1550,
      },
      { clientIp: '198.51.100.9' },
    );
    expect(listGigs.mock.calls[0]?.[0]).not.toHaveProperty('positionCode');
  });

  it('E35/E41: "Ver detalles" on the board opens the gig sheet; signed out, no upload URL is rendered (logo, place, menu)', async () => {
    const UP = 'https://app.mesero.test/api/images';
    const id = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
    const withPhotos = (g: PostingDto): PostingDto => ({
      ...g,
      restaurant: {
        ...g.restaurant,
        logoUrl: `${UP}/logos/${id}`,
        placePhotoUrls: [`${UP}/places/${id}`, 'https://images.example.org/place.webp'],
        menuUrl: `${UP}/menus/${id}`,
        cuisineTypes: ['CRIOLLA', 'MARISCOS', 'BAR'],
      },
    });
    state.result = { ok: true, data: [withPhotos(gig('g1', 'POOLED')), withPhotos(gig('g2', 'NONE'))] };
    window.history.replaceState(null, '', '/gigs?town=SAN_JUAN&detalle=g2');
    await render_({ town: 'SAN_JUAN', detalle: 'g2' });
    const dialog = screen.getByRole('dialog', { name: /· La Fonda$/ });
    expect(within(dialog).getByText('2 de 2')).toBeInTheDocument();
    // An allow-listed external photo still shows; uploads (logo, place, menu) are never handed to a signed-out visitor.
    expect(within(dialog).getByRole('img', { name: 'Foto 1 del lugar, La Fonda' })).toHaveAttribute('src', 'https://images.example.org/place.webp');
    expect(within(dialog).queryByRole('button', { name: 'Ver menú' })).toBeNull();
    expect(within(dialog).getByText('Bar y coctelería')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Aplicar' })).toHaveAttribute('href', '/login?next=/gigs/g2');
    expect(document.body.innerHTML).not.toContain('/api/images/');
    // The page behind the modal sheet is aria-hidden while it is open.
    expect(screen.getAllByRole('button', { name: /^Ver detalles/, hidden: true })).toHaveLength(2);
    window.history.replaceState(null, '', '/');
  });

  it('shows the empty message when there are no gigs', async () => {
    await render_();
    expect(screen.getByText('No hay trabajos disponibles con estos filtros.')).toBeInTheDocument();
  });

  it.each([
    ['VALIDATION', 'Revisa los filtros.'],
    ['RATE_LIMITED', 'Demasiadas búsquedas. Espera un minuto.'],
    ['UNAVAILABLE', 'La pizarra de trabajos no está disponible en este momento.'],
    ['NOT_FOUND', 'La pizarra de trabajos no está disponible en este momento.'],
  ])('shows the message for %s', async (code, text) => {
    state.result = { ok: false, code };
    await render_();
    expect(screen.getByRole('alert')).toHaveTextContent(text);
  });
});
