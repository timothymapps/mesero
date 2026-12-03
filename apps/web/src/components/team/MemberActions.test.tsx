// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setMembershipStatus } from '../../actions/hiring';
import { MemberActions } from './MemberActions';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
vi.mock('../../actions/hiring', () => ({ setMembershipStatus: vi.fn(), acceptInviteAction: vi.fn() }));

const setStatusMock = vi.mocked(setMembershipStatus);

describe('MemberActions', () => {
  beforeEach(() => {
    setStatusMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('maps PHONE_NOT_VERIFIED to its Spanish message', async () => {
    setStatusMock.mockResolvedValueOnce({ ok: false, code: 'PHONE_NOT_VERIFIED' });
    const user = userEvent.setup();
    render(<MemberActions membershipId="m1" status="PENDING" />);

    await user.click(screen.getByRole('button', { name: 'Contratar' }));

    expect(setStatusMock).toHaveBeenCalledWith('m1', 'ACTIVE');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este trabajador necesita un teléfono verificado para ser contratado.',
    );
  });

  it('maps SEAT_LIMIT to its Spanish message', async () => {
    setStatusMock.mockResolvedValueOnce({ ok: false, code: 'SEAT_LIMIT' });
    const user = userEvent.setup();
    render(<MemberActions membershipId="m1" status="PENDING" />);

    await user.click(screen.getByRole('button', { name: 'Contratar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Llegaste al límite de personas de tu plan. Mejora tu suscripción para contratar más.',
    );
  });

  it('requires the inline confirmation before ending a worker', async () => {
    setStatusMock.mockResolvedValueOnce({ ok: true, membershipId: 'm1', status: 'ENDED' });
    const user = userEvent.setup();
    render(<MemberActions membershipId="m1" status="ACTIVE" />);

    await user.click(screen.getByRole('button', { name: 'Terminar' }));
    expect(setStatusMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(setStatusMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Terminar' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Terminar' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar terminar' }));
    expect(setStatusMock).toHaveBeenCalledTimes(1);
    expect(setStatusMock).toHaveBeenCalledWith('m1', 'ENDED');
  });
});
