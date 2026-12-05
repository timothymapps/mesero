// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PostingDto } from '@mesero/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
  result: null as null | { ok: true; data: PostingDto } | { ok: false; code: string },
}));

const getGig = vi.hoisted(() => vi.fn(async (_id: string, _opts?: unknown) => state.result));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
}));

vi.mock('lib/session', () => ({ getSession: async () => state.user }));
vi.mock('components/offers/ApplyButton', () => ({ ApplyButton: ({ postingId }: { postingId: string }) => <button type="button">{`apply:${postingId}`}</button> }));

vi.mock('../../../../server/clients/gigs', async (importOriginal) => ({ visitorIpOf: (await importOriginal<typeof import('../../../../server/clients/gigs')>()).visitorIpOf, getGig }));

import { notFound } from 'next/navigation';
import GigPage, { generateMetadata } from './page';

const gig: PostingDto = {
  id: 'g1',
  restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'INDIVIDUAL', tipNote: null, cuisineTypes: [] },
  positionCode: 'COOK',
  startAt: '2027-03-05T17:00:00.000Z',
  endAt: '2027-03-05T21:00:00.000Z',
  hourlyRateCents: 1800,
  estimatedPayCents: 7200,
  tipPolicy: 'INDIVIDUAL',
  tipNote: null,
  note: null,
  status: 'OPEN',
};

const params = (id: string) => Promise.resolve({ id });

describe('/gigs/[id] page', () => {
  beforeEach(() => {
    state.user = null;
    state.result = { ok: true, data: gig };
  });
  afterEach(() => cleanup());

  it('calls notFound for a gig Marketplace does not show publicly', async () => {
    state.result = { ok: false, code: 'NOT_FOUND' };
    await expect(GigPage({ params: params('oculto') })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalled();
    const meta = await generateMetadata({ params: params('oculto') });
    expect(meta.robots).toEqual({ index: false });
  });

  it('sets metadata from the restaurant and the position', async () => {
    const meta = await generateMetadata({ params: params('g1') });
    expect(meta.title).toBe('Cocinero/a en La Fonda');
    expect(String(meta.description)).toContain('La Fonda');
  });

  it('links Aplicar to sign-in that returns to the gig when signed out', async () => {
    render(await GigPage({ params: params('g1') }));
    expect(screen.getByRole('link', { name: 'Aplicar' })).toHaveAttribute('href', '/login?next=/gigs/g1');
    expect(screen.getByText('Las propinas se manejan fuera de la app.')).toBeInTheDocument();
  });

  it('shows the apply button instead of a link when signed in', async () => {
    state.user = { id: 'u1', name: 'Ana', phoneVerified: true, isPlatformAdmin: false };
    render(await GigPage({ params: params('g1') }));
    expect(screen.getByRole('button', { name: 'apply:g1' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Aplicar' })).toBeNull();
  });

  it('E35/E41: "Ver detalles" opens the restaurant sheet; signed out it renders no upload URL, signed in it shows them with "Ver menú"', async () => {
    const UP = 'https://app.mesero.test/api/images';
    const id = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
    state.result = {
      ok: true,
      data: { ...gig, restaurant: { ...gig.restaurant, logoUrl: `${UP}/logos/${id}`, placePhotoUrls: [`${UP}/places/${id}`], menuUrl: `${UP}/menus/${id}` } },
    };
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/gigs/g1');
    render(await GigPage({ params: params('g1') }));
    await user.click(screen.getByRole('button', { name: 'Ver detalles de La Fonda' }));
    const dialog = screen.getByRole('dialog', { name: 'Cocinero/a · La Fonda' });
    expect(window.location.search).toBe('?detalle=g1');
    // A single gig: no Anterior / Siguiente.
    expect(within(dialog).queryByRole('button', { name: 'Siguiente' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Ver menú' })).toBeNull();
    expect(document.body.innerHTML).not.toContain('/api/images/');
    cleanup();

    state.user = { id: 'u1', name: 'Ana', phoneVerified: true, isPlatformAdmin: false };
    window.history.replaceState(null, '', '/gigs/g1?detalle=g1');
    render(await GigPage({ params: params('g1') }));
    const signedIn = screen.getByRole('dialog');
    expect(within(signedIn).getByRole('img', { name: 'Logo de La Fonda' })).toHaveAttribute('src', `${UP}/logos/${id}`);
    expect(within(signedIn).getByRole('button', { name: 'Ver menú' })).toBeInTheDocument();
    expect(within(signedIn).getByRole('button', { name: 'apply:g1' })).toBeInTheDocument();
    window.history.replaceState(null, '', '/');
  });

  it('shows the rate-limit message without a not-found page', async () => {
    state.result = { ok: false, code: 'RATE_LIMITED' };
    render(await GigPage({ params: params('g1') }));
    expect(screen.getByRole('alert')).toHaveTextContent('Demasiadas búsquedas. Espera un minuto.');
  });
});
