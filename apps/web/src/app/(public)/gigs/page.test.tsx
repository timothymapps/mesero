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

  it('links Aplicar to the gig when signed in', async () => {
    state.user = { id: 'u1', name: 'Ana', phoneVerified: true, isPlatformAdmin: false };
    state.result = { ok: true, data: [gig('g1', 'POOLED')] };
    await render_();
    expect(screen.getByRole('link', { name: 'Aplicar' })).toHaveAttribute('href', '/gigs/g1');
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
