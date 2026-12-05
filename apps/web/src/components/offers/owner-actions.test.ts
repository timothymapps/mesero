import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resultMessage } from './messages';

const m = vi.hoisted(() => ({
  requireMembership: vi.fn(),
  createPosting: vi.fn(),
  cancelPosting: vi.fn(),
  respondToOffer: vi.fn(),
  createOffer: vi.fn(),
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
    restaurantContext: (membership: { userId: string; restaurantId: string }) => ({ userId: membership.userId, tenantId: membership.restaurantId, scopes: [] }),
    marketplace: () => ({
      createPosting: m.createPosting,
      cancelPosting: m.cancelPosting,
      respondToOffer: m.respondToOffer,
      createOffer: m.createOffer,
    }),
  };
});

import { ServiceError, ServiceUnavailableError } from 'server/clients';
import { AuthzError } from 'server/authz';
import { cancelPostingAction, createOfferAction, createPostingAction, respondToApplicationAction } from './owner-actions';

const KEY = '6f1c2a4e-1111-4a2b-8c3d-9e0f1a2b3c4d';
const BASE = { restaurantId: 'r1', idempotencyKey: KEY, positionCode: 'SERVER', date: '2027-03-05', startTime: '18:00', endTime: '23:00', rate: '15' };

// The mocked module is typed by the real one, whose constructors take more arguments; these helpers build the same classes.
const serviceError = (code: string): Error => new (ServiceError as unknown as new (code: string) => Error)(code);
const unavailableError = (): Error => new (ServiceUnavailableError as unknown as new () => Error)();

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe('owner actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER', restaurantId: 'r1', userId: 'u1' } });
    m.createPosting.mockResolvedValue({ id: 'p1' });
    m.cancelPosting.mockResolvedValue({ id: 'p1' });
    m.respondToOffer.mockResolvedValue({ offer: {}, match: null });
    m.createOffer.mockResolvedValue({ id: 'o1' });
  });

  describe('createPostingAction', () => {
    it('sends the Puerto Rico window as UTC, the rate in cents and the idempotency key', async () => {
      const res = await createPostingAction(null, form(BASE));
      expect(res).toEqual({ ok: true, key: 'posted' });
      expect(m.requireMembership).toHaveBeenCalledWith('r1', ['OWNER', 'MANAGER']);
      expect(m.createPosting).toHaveBeenCalledWith(
        { userId: 'u1', tenantId: 'r1', scopes: [] },
        {
          restaurantId: 'r1',
          positionCode: 'SERVER',
          startAt: '2027-03-05T22:00:00.000Z',
          endAt: '2027-03-06T03:00:00.000Z',
          hourlyRateCents: 1500,
        },
        KEY,
      );
      expect(m.revalidatePath).toHaveBeenCalledWith('/offers/r1');
    });

    it('passes the tip override and note only when they are filled in', async () => {
      await createPostingAction(null, form({ ...BASE, tipPolicy: 'POOLED', note: '  Traer camisa negra  ' }));
      expect(m.createPosting.mock.calls[0]?.[1]).toMatchObject({ tipPolicyOverride: 'POOLED', note: 'Traer camisa negra' });
    });

    it('rejects a bad rate, date or key before any call', async () => {
      expect(await createPostingAction(null, form({ ...BASE, rate: 'diez' }))).toEqual({ ok: false, scope: 'posting', code: 'VALIDATION' });
      expect(await createPostingAction(null, form({ ...BASE, date: '2027-02-30' }))).toEqual({ ok: false, scope: 'posting', code: 'VALIDATION' });
      expect(await createPostingAction(null, form({ ...BASE, idempotencyKey: 'no-uuid' }))).toEqual({ ok: false, scope: 'posting', code: 'VALIDATION' });
      expect(m.createPosting).not.toHaveBeenCalled();
    });

    it('refuses a caller who is not an owner or manager of the restaurant', async () => {
      m.requireMembership.mockRejectedValueOnce(new AuthzError('FORBIDDEN'));
      expect(await createPostingAction(null, form(BASE))).toEqual({ ok: false, scope: 'posting', code: 'FORBIDDEN' });
      expect(m.createPosting).not.toHaveBeenCalled();
    });

    it('returns the service code, and UNAVAILABLE when the service is down', async () => {
      m.createPosting.mockRejectedValueOnce(serviceError('RATE_BELOW_MINIMUM'));
      expect(await createPostingAction(null, form(BASE))).toEqual({ ok: false, scope: 'posting', code: 'RATE_BELOW_MINIMUM' });
      m.createPosting.mockRejectedValueOnce(unavailableError());
      expect(await createPostingAction(null, form(BASE))).toEqual({ ok: false, scope: 'posting', code: 'UNAVAILABLE' });
    });

    it('T1303: a payment hold (402 PAYMENT_REQUIRED) reaches the form as its own code', async () => {
      m.createPosting.mockRejectedValueOnce(serviceError('PAYMENT_REQUIRED'));
      expect(await createPostingAction(null, form(BASE))).toEqual({ ok: false, scope: 'posting', code: 'PAYMENT_REQUIRED' });
    });
  });

  describe('cancelPostingAction', () => {
    it('cancels an open posting and maps CONFLICT', async () => {
      expect(await cancelPostingAction(null, form({ restaurantId: 'r1', postingId: 'p1' }))).toEqual({ ok: true, key: 'cancelled' });
      expect(m.cancelPosting).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'r1' }), 'p1');

      m.cancelPosting.mockRejectedValueOnce(serviceError('CONFLICT'));
      const res = await cancelPostingAction(null, form({ restaurantId: 'r1', postingId: 'p1' }));
      expect(resultMessage(res)).toBe('Este turno ya tiene a alguien confirmado.');
    });
  });

  describe('respondToApplicationAction', () => {
    it('returns the match status after an accept', async () => {
      m.respondToOffer.mockResolvedValueOnce({ offer: {}, match: { status: 'CONFIRMED' } });
      const res = await respondToApplicationAction(null, form({ restaurantId: 'r1', offerId: 'o1', action: 'ACCEPT' }));
      expect(res).toEqual({ ok: true, key: 'accepted', matchStatus: 'CONFIRMED' });
      expect(m.respondToOffer).toHaveBeenCalledWith(expect.anything(), 'o1', 'ACCEPT');
    });

    it('declines without a match', async () => {
      const res = await respondToApplicationAction(null, form({ restaurantId: 'r1', offerId: 'o1', action: 'DECLINE' }));
      expect(res).toEqual({ ok: true, key: 'declined' });
    });

    it('rejects an unknown action', async () => {
      const res = await respondToApplicationAction(null, form({ restaurantId: 'r1', offerId: 'o1', action: 'MAYBE' }));
      expect(res).toEqual({ ok: false, scope: 'ownerResponse', code: 'VALIDATION' });
      expect(m.respondToOffer).not.toHaveBeenCalled();
    });
  });

  describe('createOfferAction', () => {
    it('offers the posting to the worker the search returned', async () => {
      const res = await createOfferAction(null, form({ restaurantId: 'r1', postingId: 'p1', workerUserId: 'w1' }));
      expect(res).toEqual({ ok: true, key: 'offered' });
      expect(m.createOffer).toHaveBeenCalledWith(expect.anything(), { postingId: 'p1', workerUserId: 'w1' });
    });

    it('maps CONFLICT and NOT_FOUND to their copy', async () => {
      m.createOffer.mockRejectedValueOnce(serviceError('CONFLICT'));
      expect(resultMessage(await createOfferAction(null, form({ restaurantId: 'r1', postingId: 'p1', workerUserId: 'w1' })))).toBe(
        'Ya le ofreciste este turno.',
      );
      m.createOffer.mockRejectedValueOnce(serviceError('NOT_FOUND'));
      expect(resultMessage(await createOfferAction(null, form({ restaurantId: 'r1', postingId: 'p1', workerUserId: 'w1' })))).toBe(
        'Esta persona ya no está disponible.',
      );
    });
  });
});
