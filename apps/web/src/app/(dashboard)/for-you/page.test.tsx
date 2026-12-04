// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { RankedPostingDto } from '../../../components/recommend/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForYouPage from './page';

// A plain async function (not vi.fn) so a rejection is only the page's to handle.
const state = vi.hoisted(() => ({ result: [] as unknown[], error: null as unknown }));
const client = {
  recommendForMe: async () => {
    if (state.error) throw state.error;
    return state.result;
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
  restaurant: { id: 'r1', name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'NONE', tipNote: null },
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
};

async function renderPage() {
  return render(await ForYouPage());
}

describe('for-you page', () => {
  beforeEach(() => {
    state.result = [];
    state.error = null;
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
