// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { RankedPostingDto } from '../../../components/recommend/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForYouPage from './page';

// A plain async function (not vi.fn) so a rejection is only the page's to handle.
const state = vi.hoisted(() => ({ result: [] as unknown[], error: null as unknown, profile: null as unknown, profileError: null as unknown }));
const client = {
  recommendForMe: async () => {
    if (state.error) throw state.error;
    return state.result;
  },
  myProfile: async () => {
    if (state.profileError) throw state.profileError;
    return state.profile;
  },
};

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u-worker', name: 'Ana Rivera' })) }));
vi.mock('../../../server/clients', async () => {
  const http = await import('../../../server/clients/http');
  return {
    marketplace: () => client,
    workerContext: (userId: string) => ({ userId, scopes: ['profile:read'] }),
    ServiceError: http.ServiceError,
    ServiceUnavailableError: http.ServiceUnavailableError,
  };
});

const POSTING: RankedPostingDto = {
  id: 'gig-9',
  restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'NONE', tipNote: null, cuisineTypes: [] },
  positionCode: 'COOK',
  startAt: '2027-12-05T22:00:00.000Z',
  endAt: '2027-12-06T03:00:00.000Z',
  hourlyRateCents: 2000,
  estimatedPayCents: 10000,
  tipPolicy: 'NONE',
  tipNote: null,
  note: null,
  status: 'OPEN',
  score: 0.7,
  reasons: ['matching.reason.available', 'matching.reason.rate_above_minimum'],
  mismatches: [],
};

// Outside preferences: Ponce, $12.00/h.
const OUTSIDE: RankedPostingDto = {
  ...POSTING,
  id: 'gig-10',
  restaurant: { ...POSTING.restaurant, id: 'r2', name: 'El Fogón', slug: 'el-fogon', townCode: 'PONCE' },
  positionCode: 'SERVER',
  hourlyRateCents: 1200,
  score: 0.9,
  reasons: ['matching.reason.available'],
  mismatches: ['matching.mismatch.town', 'matching.mismatch.rate'],
};

const PROFILE = { positions: ['COOK', 'SERVER'], townCodes: ['SAN_JUAN'], minHourlyCents: 1500, minShiftMinutes: null, maxShiftMinutes: null, maxHoursPerWeek: null };

async function renderPage(query: Record<string, string> = {}) {
  return render(await ForYouPage({ searchParams: Promise.resolve(query) }));
}

describe('for-you page', () => {
  beforeEach(() => {
    state.result = [];
    state.error = null;
    state.profile = PROFILE;
    state.profileError = null;
  });
  afterEach(() => cleanup());

  it('shows each ranked posting as a card linking to its gig, with reason chips', async () => {
    state.result = [POSTING];
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Cocinero/a' })).toBeInTheDocument();
    expect(screen.getByText('$20.00/hora')).toBeInTheDocument();
    expect(screen.getByText('Paga sobre su mínimo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver trabajo' })).toHaveAttribute('href', '/gigs/gig-9');
  });

  it('T1306: gigs outside preferences show the chip and the reasons, after the ones that fit; no filter when all fit', async () => {
    state.result = [POSTING, OUTSIDE];
    await renderPage();
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(2);
    expect(cards[0]).not.toHaveTextContent('Fuera de tus preferencias');
    expect(cards[1]).toHaveTextContent('Fuera de tus preferencias');
    expect(cards[1]).toHaveTextContent('Ponce no está en tus pueblos');
    expect(cards[1]).toHaveTextContent('Paga $12.00/h; tu mínimo es $15.00/h');
    expect(screen.getByRole('link', { name: 'Todos' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Solo dentro de mis preferencias' })).toHaveAttribute('href', '/for-you?solo=1');

    cleanup();
    state.result = [POSTING];
    await renderPage();
    expect(screen.queryByRole('link', { name: 'Solo dentro de mis preferencias' })).not.toBeInTheDocument();
  });

  it('?solo=1 keeps only the gigs within preferences', async () => {
    state.result = [POSTING, OUTSIDE];
    await renderPage({ solo: '1' });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.queryByText('Fuera de tus preferencias')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Solo dentro de mis preferencias' })).toHaveAttribute('aria-current', 'page');

    cleanup();
    state.result = [OUTSIDE];
    await renderPage({ solo: '1' });
    expect(screen.getByText('No hay trabajos dentro de tus preferencias por ahora.')).toBeInTheDocument();
  });

  it('the profile failing to load only drops the numbers from the lines', async () => {
    const http = await import('../../../server/clients/http');
    state.profileError = new http.ServiceUnavailableError('marketplace', 'timeout');
    state.result = [OUTSIDE];
    await renderPage();
    expect(screen.getByText('No está en tus pueblos')).toBeInTheDocument();
    expect(screen.getByText('Paga menos que tu mínimo')).toBeInTheDocument();
  });

  it('no worker profile → the create-profile message with a link to /me/profile', async () => {
    const http = await import('../../../server/clients/http');
    state.error = new http.ServiceError('marketplace', 404, 'NOT_FOUND');
    await renderPage();
    expect(screen.getByText('Crea tu perfil para ver trabajos recomendados.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a mi perfil' })).toHaveAttribute('href', '/me/profile');
  });

  it('service unavailable → the try-again message', async () => {
    const http = await import('../../../server/clients/http');
    state.error = new http.ServiceUnavailableError('marketplace', 'timeout');
    await renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar los trabajos recomendados ahora.');
  });

  it('nothing recommended → the empty message', async () => {
    state.result = [];
    await renderPage();
    expect(screen.getByText('No hay trabajos recomendados por ahora.')).toBeInTheDocument();
  });
});
