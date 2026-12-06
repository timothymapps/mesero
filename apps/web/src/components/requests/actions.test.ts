// T1505 time off and swap actions: every action re-checks the membership (any role for staff actions, OWNER/MANAGER for
// decisions) and acts with the restaurant as tenant; dates become [00:00 first day, 00:00 after last day) in Puerto
// Rico; codes only come back.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  requireMembership: vi.fn(),
  createTimeOff: vi.fn(),
  cancelTimeOff: vi.fn(),
  decideTimeOff: vi.fn(),
  createSwap: vi.fn(),
  cancelSwap: vi.fn(),
  decideSwap: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }));
vi.mock('server/authz', () => {
  class AuthzError extends Error {}
  return { AuthzError, requireMembership: m.requireMembership };
});
vi.mock('server/clients', () => {
  class ServiceError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {}
  return {
    ServiceError,
    ServiceUnavailableError,
    restaurantContext: (membership: { userId: string; restaurantId: string; role: string }) => ({
      userId: membership.userId,
      tenantId: membership.restaurantId,
      role: membership.role,
    }),
    workforce: () => ({
      createTimeOff: m.createTimeOff,
      cancelTimeOff: m.cancelTimeOff,
      decideTimeOff: m.decideTimeOff,
      createSwap: m.createSwap,
      cancelSwap: m.cancelSwap,
      decideSwap: m.decideSwap,
    }),
  };
});

import { AuthzError } from 'server/authz';
import { ServiceError } from 'server/clients';
import {
  cancelSwapAction,
  cancelTimeOffAction,
  decideSwapAction,
  decideTimeOffAction,
  requestSwapAction,
  requestTimeOffAction,
} from './actions';
import { requestResultMessage } from './messages';

const ID = '00000000-0000-4000-8000-0000000000f1';
const STAFF2 = '00000000-0000-4000-8000-0000000000b2';
const serviceError = (code: string): Error => new (ServiceError as unknown as new (code: string) => Error)(code);
const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};
const asStaff = () => m.requireMembership.mockResolvedValue({ user: { id: 'u-andres' }, membership: { role: 'STAFF' } });

describe('time off and swap actions (T1505)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    asStaff();
    for (const fn of [m.createTimeOff, m.cancelTimeOff, m.decideTimeOff, m.createSwap, m.cancelSwap, m.decideSwap]) fn.mockResolvedValue({});
  });

  it('staff asks for Saturday off: whole Puerto Rico days, the reason, the restaurant as tenant', async () => {
    const res = await requestTimeOffAction(null, form({ restaurantId: 'r1', from: '2027-03-06', to: '2027-03-06', reason: 'Boda' }));
    expect(res).toEqual({ ok: true, key: 'requested' });
    expect(m.requireMembership).toHaveBeenCalledWith('r1', undefined);
    expect(m.createTimeOff).toHaveBeenCalledWith(
      { userId: 'u-andres', tenantId: 'r1', role: 'STAFF' },
      { restaurantId: 'r1', startAt: '2027-03-06T04:00:00.000Z', endAt: '2027-03-07T04:00:00.000Z', reason: 'Boda' },
    );
    expect(m.revalidatePath).toHaveBeenCalledWith('/schedule/r1/requests');
    expect(requestResultMessage(res)).toBe('Solicitud enviada. Tu encargado la revisará.');
  });

  it('reversed or malformed dates are VALIDATION before any call', async () => {
    expect(await requestTimeOffAction(null, form({ restaurantId: 'r1', from: '2027-03-07', to: '2027-03-06' }))).toEqual({ ok: false, code: 'VALIDATION' });
    expect(await requestTimeOffAction(null, form({ restaurantId: 'r1', from: 'x', to: '2027-03-06' }))).toEqual({ ok: false, code: 'VALIDATION' });
    expect(m.requireMembership).not.toHaveBeenCalled();
    expect(m.createTimeOff).not.toHaveBeenCalled();
  });

  it('not a member of that restaurant → FORBIDDEN, nothing sent', async () => {
    m.requireMembership.mockRejectedValue(new AuthzError('NOT_FOUND'));
    expect(await requestTimeOffAction(null, form({ restaurantId: 'r2', from: '2027-03-06', to: '2027-03-06' }))).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await cancelTimeOffAction(null, form({ restaurantId: 'r2', id: ID }))).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await requestSwapAction(null, form({ restaurantId: 'r2', shiftId: ID, toStaffId: STAFF2 }))).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await cancelSwapAction(null, form({ restaurantId: 'r2', id: ID }))).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(m.createTimeOff).not.toHaveBeenCalled();
    expect(m.cancelTimeOff).not.toHaveBeenCalled();
    expect(m.createSwap).not.toHaveBeenCalled();
    expect(m.cancelSwap).not.toHaveBeenCalled();
  });

  it('withdraw and swap send the ids; a request of another restaurant comes back NOT_FOUND from Workforce', async () => {
    expect(await cancelTimeOffAction(null, form({ restaurantId: 'r1', id: ID }))).toEqual({ ok: true, key: 'cancelled' });
    expect(m.cancelTimeOff).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'r1' }), ID);
    expect(await requestSwapAction(null, form({ restaurantId: 'r1', shiftId: ID, toStaffId: STAFF2 }))).toEqual({ ok: true, key: 'swapRequested' });
    expect(m.createSwap).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'r1' }), { shiftId: ID, toStaffId: STAFF2 });
    m.cancelSwap.mockRejectedValue(serviceError('NOT_FOUND'));
    expect(await cancelSwapAction(null, form({ restaurantId: 'r1', id: ID }))).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('decisions need OWNER or MANAGER; staff get FORBIDDEN and nothing is decided', async () => {
    m.requireMembership.mockImplementation(async (_r: string, roles?: readonly string[]) => {
      if (roles) throw new AuthzError('FORBIDDEN');
      return { user: { id: 'u-andres' }, membership: { role: 'STAFF' } };
    });
    expect(await decideTimeOffAction(null, form({ restaurantId: 'r1', id: ID, decision: 'APPROVED' }))).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await decideSwapAction(null, form({ restaurantId: 'r1', id: ID, decision: 'APPROVED' }))).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(m.decideTimeOff).not.toHaveBeenCalled();
    expect(m.decideSwap).not.toHaveBeenCalled();
  });

  it('the owner approves time off and denies a swap; a self-decision comes back FORBIDDEN with its copy', async () => {
    m.requireMembership.mockResolvedValue({ user: { id: 'u-carmen' }, membership: { role: 'OWNER' } });
    expect(await decideTimeOffAction(null, form({ restaurantId: 'r1', id: ID, decision: 'APPROVED' }))).toEqual({ ok: true, key: 'approved' });
    expect(m.requireMembership).toHaveBeenCalledWith('r1', ['OWNER', 'MANAGER']);
    expect(m.decideTimeOff).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'r1', role: 'OWNER' }), ID, 'APPROVED');
    expect(await decideSwapAction(null, form({ restaurantId: 'r1', id: ID, decision: 'DENIED' }))).toEqual({ ok: true, key: 'denied' });
    expect(await decideSwapAction(null, form({ restaurantId: 'r1', id: ID, decision: 'MAYBE' }))).toEqual({ ok: false, code: 'VALIDATION' });
  });

  it('a manager approves a teammate\'s time off (T1605); deciding their own is SELF_DECISION with its copy', async () => {
    m.requireMembership.mockResolvedValue({ user: { id: 'u-ines' }, membership: { role: 'MANAGER' } });
    expect(await decideTimeOffAction(null, form({ restaurantId: 'r1', id: ID, decision: 'APPROVED' }))).toEqual({ ok: true, key: 'approved' });
    expect(m.requireMembership).toHaveBeenCalledWith('r1', ['OWNER', 'MANAGER']);
    expect(m.decideTimeOff).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'r1', role: 'MANAGER' }), ID, 'APPROVED');
    m.decideSwap.mockRejectedValue(serviceError('SELF_DECISION'));
    const res = await decideSwapAction(null, form({ restaurantId: 'r1', id: ID, decision: 'APPROVED' }));
    expect(res).toEqual({ ok: false, code: 'SELF_DECISION' });
    expect(requestResultMessage(res)).toBe('Otra persona del equipo debe decidir tu solicitud.');
  });

  it('a plain FORBIDDEN from Workforce keeps its own copy', async () => {
    m.decideTimeOff.mockRejectedValue(serviceError('FORBIDDEN'));
    const res = await decideTimeOffAction(null, form({ restaurantId: 'r1', id: ID, decision: 'APPROVED' }));
    expect(requestResultMessage(res)).toBe('No puedes decidir tu propia solicitud.');
  });
});
