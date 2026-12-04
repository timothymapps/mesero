import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  requireMembership: vi.fn(),
  setupPaymentMethod: vi.fn(),
  confirmPaymentMethod: vi.fn(),
  charges: vi.fn(),
  confirmPayment: vi.fn(),
  setAutoPay: vi.fn(),
  requireUser: vi.fn(),
}));

vi.mock('lib/session', () => ({ requireUser: m.requireUser }));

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
    restaurantContext: (membership: { userId: string; restaurantId: string }) => ({ userId: membership.userId, tenantId: membership.restaurantId, scopes: [] }),
    payments: () => ({
      setupPaymentMethod: m.setupPaymentMethod,
      confirmPaymentMethod: m.confirmPaymentMethod,
      charges: m.charges,
      confirmPayment: m.confirmPayment,
      setAutoPay: m.setAutoPay,
    }),
    marketplace: () => ({ listMatches: vi.fn(async () => []) }),
  };
});

import { ServiceError, ServiceUnavailableError } from 'server/clients';
import { AuthzError } from 'server/authz';
import { confirmHoursAction, finishCardSetupAction, setAutoPayAction, startCardSetupAction } from './actions';

const R = '11111111-1111-4111-8111-111111111111';
const M = '22222222-2222-4222-8222-222222222222';
const W = '33333333-3333-4333-8333-333333333333';
const W_OTHER = '44444444-4444-4444-8444-444444444444';
const CTX = { userId: 'u1', tenantId: R, scopes: [] };

// The mocked classes are typed by the real ones, whose constructors take more arguments.
const serviceError = (code: string): Error => new (ServiceError as unknown as new (code: string) => Error)(code);
const unavailableError = (detail: string): Error => new (ServiceUnavailableError as unknown as new (d: string) => Error)(detail);

function hoursForm(hours: string, minutes: string, reason = ''): FormData {
  const fd = new FormData();
  fd.set('hours', hours);
  fd.set('minutes', minutes);
  fd.set('reason', reason);
  return fd;
}

const pendingItem = { matchId: M, status: 'PENDING', confirmedAt: null, disputed: false, proposedMinutes: 300, scheduledMinutes: 300 };

describe('payment actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER', restaurantId: R, userId: 'u1' } });
    m.setupPaymentMethod.mockResolvedValue({ clientSecret: 'seti_1_secret_abc' });
    m.confirmPaymentMethod.mockResolvedValue({ saved: true });
    m.charges.mockResolvedValue({ feeEnabled: false, items: [pendingItem] });
    m.confirmPayment.mockResolvedValue({});
    m.requireUser.mockResolvedValue({ id: 'u1', name: 'Ana R', phoneVerified: true, isPlatformAdmin: false });
    m.setAutoPay.mockResolvedValue({ mode: 'ALL', workerUserIds: [], hasPaymentMethod: true, updatedAt: null });
  });

  describe('startCardSetupAction', () => {
    it('returns the clientSecret for an owner or manager', async () => {
      expect(await startCardSetupAction(R)).toEqual({ ok: true, clientSecret: 'seti_1_secret_abc' });
      expect(m.requireMembership).toHaveBeenCalledWith(R, ['OWNER', 'MANAGER']);
      expect(m.setupPaymentMethod).toHaveBeenCalledWith(CTX);
    });

    it('a non-member gets FORBIDDEN and no service call', async () => {
      m.requireMembership.mockRejectedValue(new AuthzError('NOT_FOUND'));
      expect(await startCardSetupAction(R)).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(m.setupPaymentMethod).not.toHaveBeenCalled();
    });

    it('an outage returns a code only', async () => {
      m.setupPaymentMethod.mockRejectedValue(unavailableError('connect ECONNREFUSED 10.0.0.5 seti_secret'));
      const res = await startCardSetupAction(R);
      expect(res).toEqual({ ok: false, code: 'UNAVAILABLE' });
      expect(JSON.stringify(res)).not.toMatch(/ECONNREFUSED|seti_secret/);
    });
  });

  describe('finishCardSetupAction', () => {
    it('saves the card when Payments confirms the setup', async () => {
      expect(await finishCardSetupAction(R, 'seti_123')).toEqual({ ok: true });
      expect(m.confirmPaymentMethod).toHaveBeenCalledWith(CTX, 'seti_123');
    });

    it('reports NOT_SAVED when the setup belongs elsewhere', async () => {
      m.confirmPaymentMethod.mockResolvedValue({ saved: false });
      expect(await finishCardSetupAction(R, 'seti_123')).toEqual({ ok: false, code: 'NOT_SAVED' });
    });

    it('an invalid setup intent id is VALIDATION and makes no call', async () => {
      expect(await finishCardSetupAction(R, 'pi_123; drop')).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.requireMembership).not.toHaveBeenCalled();
      expect(m.confirmPaymentMethod).not.toHaveBeenCalled();
    });
  });

  describe('confirmHoursAction', () => {
    it('a non-member gets FORBIDDEN and no payments call', async () => {
      m.requireMembership.mockRejectedValue(new AuthzError('NOT_FOUND'));
      expect(await confirmHoursAction(R, M, hoursForm('5', '00'))).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(m.charges).not.toHaveBeenCalled();
      expect(m.confirmPayment).not.toHaveBeenCalled();
    });

    it('an invalid matchId is VALIDATION and makes no call', async () => {
      expect(await confirmHoursAction(R, 'not-a-uuid', hoursForm('5', '00'))).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.requireMembership).not.toHaveBeenCalled();
      expect(m.confirmPayment).not.toHaveBeenCalled();
    });

    it('minutes out of range are VALIDATION', async () => {
      expect(await confirmHoursAction(R, M, hoursForm('5', '75'))).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.confirmPayment).not.toHaveBeenCalled();
    });

    it('changed hours without a reason are refused and never confirmed', async () => {
      expect(await confirmHoursAction(R, M, hoursForm('4', '00'))).toEqual({ ok: false, code: 'REASON_REQUIRED' });
      expect(m.confirmPayment).not.toHaveBeenCalled();
    });

    it('changed hours with a reason confirm the new minutes and the reason', async () => {
      expect(await confirmHoursAction(R, M, hoursForm('4', '00', '  Salió antes  '))).toEqual({ ok: true });
      expect(m.confirmPayment).toHaveBeenCalledWith(CTX, M, { confirmedMinutes: 240, adjustmentReason: 'Salió antes' });
    });

    it('unchanged hours confirm the proposed hours with no minutes sent', async () => {
      expect(await confirmHoursAction(R, M, hoursForm('5', '00'))).toEqual({ ok: true });
      expect(m.confirmPayment).toHaveBeenCalledWith(CTX, M, {});
    });

    it('a payment that is no longer pending is refused', async () => {
      m.charges.mockResolvedValue({ feeEnabled: false, items: [{ ...pendingItem, confirmedAt: '2027-03-05T05:00:00.000Z' }] });
      expect(await confirmHoursAction(R, M, hoursForm('5', '00'))).toEqual({ ok: false, code: 'NOT_CONFIRMABLE' });
      expect(m.confirmPayment).not.toHaveBeenCalled();
    });

    it('a service conflict maps to NOT_CONFIRMABLE and an outage to UNAVAILABLE, without service text', async () => {
      m.confirmPayment.mockRejectedValue(serviceError('CONFLICT'));
      expect(await confirmHoursAction(R, M, hoursForm('5', '00'))).toEqual({ ok: false, code: 'NOT_CONFIRMABLE' });

      m.confirmPayment.mockRejectedValue(unavailableError('payments ECONNREFUSED 10.0.0.7 secret'));
      const res = await confirmHoursAction(R, M, hoursForm('5', '00'));
      expect(res).toEqual({ ok: false, code: 'UNAVAILABLE' });
      expect(JSON.stringify(res)).not.toMatch(/ECONNREFUSED|secret/);
    });
  });

  describe('setAutoPayAction', () => {
    // A ServiceError with the HTTP status and the problem fields, as the real client builds it.
    const problem = (code: string, status: number, fields?: Record<string, string>): Error =>
      Object.assign(serviceError(code), { status, fields });

    beforeEach(() => {
      m.charges.mockResolvedValue({ feeEnabled: false, items: [{ ...pendingItem, workerUserId: W }] });
    });

    it('reads the signed-in user first', async () => {
      await setAutoPayAction(R, { mode: 'OFF' });
      expect(m.requireUser).toHaveBeenCalled();
    });

    it('a manager is refused with FORBIDDEN and Payments is never called', async () => {
      m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'MANAGER', restaurantId: R, userId: 'u1' } });
      m.requireMembership.mockRejectedValue(new AuthzError('FORBIDDEN'));
      expect(await setAutoPayAction(R, { mode: 'ALL' })).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(m.requireMembership).toHaveBeenCalledWith(R, ['OWNER']);
      expect(m.setAutoPay).not.toHaveBeenCalled();
      expect(m.charges).not.toHaveBeenCalled();
    });

    it('a non-member is refused with FORBIDDEN', async () => {
      m.requireMembership.mockRejectedValue(new AuthzError('NOT_FOUND'));
      expect(await setAutoPayAction(R, { mode: 'OFF' })).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(m.setAutoPay).not.toHaveBeenCalled();
    });

    it('a bad restaurant id, mode or worker id is VALIDATION and makes no call', async () => {
      expect(await setAutoPayAction('not-a-uuid', { mode: 'OFF' })).toEqual({ ok: false, code: 'VALIDATION' });
      expect(await setAutoPayAction(R, { mode: 'SOMETIMES' })).toEqual({ ok: false, code: 'VALIDATION' });
      expect(await setAutoPayAction(R, { mode: 'SELECTED', workerUserIds: ['pi_123'] })).toEqual({ ok: false, code: 'VALIDATION' });
      expect(await setAutoPayAction(R, { mode: 'ALL', workerUserIds: [W] })).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.requireMembership).not.toHaveBeenCalled();
      expect(m.setAutoPay).not.toHaveBeenCalled();
    });

    it('SELECTED with an id that has no charges here is refused before Payments is asked to save', async () => {
      expect(await setAutoPayAction(R, { mode: 'SELECTED', workerUserIds: [W, W_OTHER] })).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.setAutoPay).not.toHaveBeenCalled();
    });

    it('SELECTED with listed workers saves them through Payments with the owner context', async () => {
      expect(await setAutoPayAction(R, { mode: 'SELECTED', workerUserIds: [W] })).toEqual({ ok: true });
      expect(m.setAutoPay).toHaveBeenCalledWith(CTX, R, { mode: 'SELECTED', workerUserIds: [W] });
    });

    it('ALL is saved without reading the worker list', async () => {
      expect(await setAutoPayAction(R, { mode: 'ALL' })).toEqual({ ok: true });
      expect(m.setAutoPay).toHaveBeenCalledWith(CTX, R, { mode: 'ALL' });
      expect(m.charges).not.toHaveBeenCalled();
    });

    it('a 422 with a paymentMethod field maps to PAYMENT_METHOD_REQUIRED', async () => {
      m.setAutoPay.mockRejectedValue(problem('VALIDATION', 422, { paymentMethod: 'required' }));
      expect(await setAutoPayAction(R, { mode: 'ALL' })).toEqual({ ok: false, code: 'PAYMENT_METHOD_REQUIRED' });
    });

    it('another 422 is not the card message: it maps to UNAVAILABLE like other unexpected errors, without service text', async () => {
      m.setAutoPay.mockRejectedValue(problem('VALIDATION', 422, { mode: 'invalid' }));
      expect(await setAutoPayAction(R, { mode: 'ALL' })).toEqual({ ok: false, code: 'UNAVAILABLE' });

      m.setAutoPay.mockRejectedValue(unavailableError('payments ECONNREFUSED 10.0.0.7 secret'));
      const res = await setAutoPayAction(R, { mode: 'ALL' });
      expect(res).toEqual({ ok: false, code: 'UNAVAILABLE' });
      expect(JSON.stringify(res)).not.toMatch(/ECONNREFUSED|secret/);
    });
  });
});
