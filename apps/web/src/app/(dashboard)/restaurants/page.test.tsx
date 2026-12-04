// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ findMany: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1', name: 'Ana R' })) }));
vi.mock('lib/db', () => ({ db: () => ({ membership: { findMany: m.findMany } }) }));

import RestaurantsPage from './page';

const R = '11111111-1111-4111-8111-111111111111';

describe('/restaurants page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  it('links each restaurant to its payments page', async () => {
    m.findMany.mockResolvedValue([{ restaurant: { id: R, name: 'Casa Pepe' } }]);
    render(await RestaurantsPage());
    expect(screen.getByRole('link', { name: 'Pagos' })).toHaveAttribute('href', `/payments/${R}`);
    expect(screen.getByRole('link', { name: 'Invitaciones' })).toHaveAttribute('href', `/restaurants/${R}/invites`);
  });

  it('links each restaurant to its positions page', async () => {
    m.findMany.mockResolvedValue([{ restaurant: { id: R, name: 'Casa Pepe' } }]);
    render(await RestaurantsPage());
    expect(screen.getByRole('link', { name: 'Puestos' })).toHaveAttribute('href', `/restaurants/${R}/positions`);
  });
});
