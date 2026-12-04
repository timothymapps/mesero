// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';

const m = vi.hoisted(() => ({ requireMembership: vi.fn(), listPositions: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1', name: 'Ana R' })) }));
vi.mock('components/positions/actions', () => ({
  createPositionAction: vi.fn(),
  addCommonPositionsAction: vi.fn(),
  renamePositionAction: vi.fn(),
  setPositionArchivedAction: vi.fn(),
}));
vi.mock('../../../../../server/authz', () => {
  class AuthzError extends Error {}
  return { AuthzError, requireMembership: m.requireMembership };
});
vi.mock('../../../../../server/clients', () => {
  class ServiceError extends Error {}
  class ServiceUnavailableError extends Error {}
  return {
    ServiceError,
    ServiceUnavailableError,
    restaurantContext: () => ({ userId: 'u1', tenantId: 'r1', scopes: [] }),
    workforce: () => ({ listPositions: m.listPositions }),
  };
});

import { notFound } from 'next/navigation';
import { AuthzError } from '../../../../../server/authz';
import RestaurantPositionsPage from './page';

const R = '11111111-1111-4111-8111-111111111111';
const item = (over: Record<string, unknown>) => ({ restaurantId: R, code: 'SERVER', name: 'Mesero/a', archived: false, ...over });

describe('/restaurants/[id]/positions page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER', restaurantId: R, userId: 'u1' } });
    m.listPositions.mockResolvedValue({ items: [] });
  });
  afterEach(() => cleanup());

  it('lets an OWNER or MANAGER in and asks for both active and archived positions', async () => {
    m.listPositions.mockResolvedValue({ items: [item({ id: 'a' })] });
    render(await RestaurantPositionsPage({ params: Promise.resolve({ id: R }), searchParams: Promise.resolve({}) }));
    expect(m.requireMembership).toHaveBeenCalledWith(R, ['OWNER', 'MANAGER']);
    expect(m.listPositions).toHaveBeenCalledWith(expect.anything(), { restaurantId: R, includeArchived: true });
  });

  it('a STAFF member or a non-member gets notFound and nothing is loaded', async () => {
    m.requireMembership.mockRejectedValueOnce(new AuthzError('FORBIDDEN'));
    await expect(RestaurantPositionsPage({ params: Promise.resolve({ id: R }), searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalled();
    expect(m.listPositions).not.toHaveBeenCalled();
  });

  it('splits active from archived, and archived ones sit in a collapsed details section', async () => {
    m.listPositions.mockResolvedValue({
      items: [item({ id: 'a', name: 'Salón' }), item({ id: 'b', code: 'COOK', name: 'Cocina vieja', archived: true })],
    });
    const { container } = render(await RestaurantPositionsPage({ params: Promise.resolve({ id: R }), searchParams: Promise.resolve({}) }));
    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute('open');
    expect(within(details as HTMLElement).getByText('Cocina vieja')).toBeInTheDocument();
    expect(within(details as HTMLElement).getByRole('button', { name: 'Restaurar' })).toBeInTheDocument();
    expect(screen.getByText('Salón')).toBeInTheDocument();
    expect(within(details as HTMLElement).queryByText('Salón')).not.toBeInTheDocument();
  });

  it('E33 after creating a restaurant (?nuevo=1) shows the welcome line and the emphasized common-positions button', async () => {
    render(await RestaurantPositionsPage({ params: Promise.resolve({ id: R }), searchParams: Promise.resolve({ nuevo: '1' }) }));
    expect(screen.getByText(esPR.owner.positions.welcome)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: esPR.owner.positions.addCommon })).toHaveAttribute('data-emphasized', 'true');
  });

  it('without ?nuevo the welcome line is not shown and the button keeps the plain style', async () => {
    render(await RestaurantPositionsPage({ params: Promise.resolve({ id: R }), searchParams: Promise.resolve({}) }));
    expect(screen.queryByText(esPR.owner.positions.welcome)).toBeNull();
    expect(screen.getByRole('button', { name: esPR.owner.positions.addCommon })).not.toHaveAttribute('data-emphasized');
  });

  it('shows the generic message when the workforce service is down', async () => {
    const { ServiceUnavailableError } = await import('../../../../../server/clients');
    m.listPositions.mockRejectedValueOnce(new (ServiceUnavailableError as unknown as new () => Error)());
    render(await RestaurantPositionsPage({ params: Promise.resolve({ id: R }), searchParams: Promise.resolve({}) }));
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos completar la acción ahora. Intenta de nuevo.');
  });
});
