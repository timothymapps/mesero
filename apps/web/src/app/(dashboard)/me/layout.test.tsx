// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ isWorker: false }));
const isWorkerFor = vi.hoisted(() => vi.fn(async (_userId: string) => state.isWorker));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1' })) }));
vi.mock('server/nav', () => ({ isWorkerFor }));

import MeLayout from './layout';

const WORKER_TABS = ['Mis turnos', 'Mi disponibilidad', 'Calendario', 'Mis horas', 'Días libres y cambios', 'Pagos', 'Mis ganancias'];

async function renderTabs() {
  render(await MeLayout({ children: <p>contenido</p> }));
  const nav = screen.getByRole('navigation');
  return within(nav)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

describe('/me tabs (T1304)', () => {
  beforeEach(() => {
    isWorkerFor.mockClear();
  });
  afterEach(() => cleanup());

  it('owner without a worker profile sees no worker sub-tabs, but keeps Mi perfil and Notificaciones', async () => {
    state.isWorker = false;
    const tabs = await renderTabs();
    expect(isWorkerFor).toHaveBeenCalledWith('u1');
    expect(tabs).toEqual(['Mi perfil', 'Notificaciones']);
    for (const label of WORKER_TABS) expect(tabs).not.toContain(label);
  });

  it('gig worker sees the worker sub-tabs next to Mi perfil and Notificaciones', async () => {
    state.isWorker = true;
    const tabs = await renderTabs();
    expect(tabs).toEqual(['Mis turnos', 'Mi disponibilidad', 'Calendario', 'Mis horas', 'Días libres y cambios', 'Mi perfil', 'Notificaciones', 'Pagos', 'Mis ganancias']);
  });

  it('owner who is also a worker (has a worker profile) sees the worker sub-tabs', async () => {
    // The audience rule (server/nav audiencesFor) answers true for an owner with a worker profile.
    state.isWorker = true;
    const tabs = await renderTabs();
    expect(tabs).toEqual(expect.arrayContaining(['Mis turnos', 'Mi perfil', 'Notificaciones']));
  });
});
