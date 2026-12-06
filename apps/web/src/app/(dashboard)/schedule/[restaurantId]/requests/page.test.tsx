// @vitest-environment jsdom
// T1505 "Solicitudes del personal": owners/managers see pending time off (with the reason) and swaps with Aprobar /
// Rechazar named for the person; anyone else gets the uniform 404.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ loadPendingRequests: vi.fn() }));
vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u-carmen' })) }));
vi.mock('server/authz', () => ({
  AuthzError: class AuthzError extends Error {},
  requireMembership: vi.fn(async () => ({ membership: { role: 'OWNER', restaurantId: 'r1' } })),
}));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('server/requests/load', () => ({ loadPendingRequests: h.loadPendingRequests }));
vi.mock('components/requests/actions', () => ({
  cancelTimeOffAction: vi.fn(),
  cancelSwapAction: vi.fn(),
  decideTimeOffAction: vi.fn(),
  decideSwapAction: vi.fn(),
  requestTimeOffAction: vi.fn(),
  requestSwapAction: vi.fn(),
}));
vi.mock('server/clients', async () => {
  const http = await import('../../../../../server/clients/http');
  return { restaurantContext: (m: unknown) => m, ServiceError: http.ServiceError, ServiceUnavailableError: http.ServiceUnavailableError };
});

const { default: StaffRequestsPage } = await import('./page');
const O = esPR.requests.owner;

describe('Solicitudes del personal (T1505)', () => {
  afterEach(cleanup);

  it('lists pending time off with the reason and swaps, each with named Aprobar / Rechazar', async () => {
    h.loadPendingRequests.mockResolvedValue({
      timeOff: [
        {
          request: { id: 't1', restaurantId: 'r1', staffId: 'stf-andres', startAt: '2027-03-06T04:00:00.000Z', endAt: '2027-03-07T04:00:00.000Z', reason: 'Boda', status: 'PENDING' },
          name: 'Andrés P.',
        },
      ],
      swaps: [{ swap: { id: 'sw1', shiftId: 's1', fromStaffId: 'a', toStaffId: 'b', status: 'PENDING' }, fromName: 'Ana R.', toName: 'Diego V.', shiftLabel: 'Turno X' }],
    });
    render(await StaffRequestsPage({ params: Promise.resolve({ restaurantId: 'r1' }) }));
    expect(screen.getByText(`${O.reason}: Boda`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${O.approve}: Andrés P., sábado, 6 de marzo` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${O.deny}: Ana R. → Diego V.` })).toBeInTheDocument();
  });

  it('a staff member or a non-member gets notFound', async () => {
    const authz = await import('server/authz');
    vi.mocked(authz.requireMembership).mockRejectedValueOnce(new authz.AuthzError('FORBIDDEN'));
    await expect(StaffRequestsPage({ params: Promise.resolve({ restaurantId: 'r1' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(vi.mocked(authz.requireMembership)).toHaveBeenLastCalledWith('r1', ['OWNER', 'MANAGER']);
  });
});
