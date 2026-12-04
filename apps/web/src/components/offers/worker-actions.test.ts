import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resultMessage } from './messages';

const m = vi.hoisted(() => ({
  apply: vi.fn(),
  respondToOffer: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }));
vi.mock('lib/session', () => ({ requireUser: async () => ({ id: 'w1', name: 'Ana R', phoneVerified: true, isPlatformAdmin: false }) }));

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
    workerContext: (userId: string) => ({ userId, scopes: [] }),
    marketplace: () => ({ apply: m.apply, respondToOffer: m.respondToOffer }),
  };
});

import { ServiceError } from 'server/clients';
import { applyToPostingAction, respondToOfferAction } from './worker-actions';

// The mocked module is typed by the real one, whose constructors take more arguments; these helpers build the same classes.
const serviceError = (code: string): Error => new (ServiceError as unknown as new (code: string) => Error)(code);

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe('worker actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.apply.mockResolvedValue({ id: 'o2' });
    m.respondToOffer.mockResolvedValue({ offer: {}, match: null });
  });

  it('applies to a posting as the session user', async () => {
    expect(await applyToPostingAction(null, form({ postingId: 'p1' }))).toEqual({ ok: true, key: 'applied' });
    expect(m.apply).toHaveBeenCalledWith({ userId: 'w1', scopes: [] }, { postingId: 'p1' });
  });

  it('maps apply failures to codes the card can show', async () => {
    m.apply.mockRejectedValueOnce(serviceError('UNPROCESSABLE'));
    const res = await applyToPostingAction(null, form({ postingId: 'p1' }));
    expect(res).toEqual({ ok: false, scope: 'apply', code: 'UNPROCESSABLE' });
    expect(resultMessage(res)).toBe('Primero crea tu perfil.');
  });

  it('returns the match status after an accept', async () => {
    m.respondToOffer.mockResolvedValueOnce({ offer: {}, match: { status: 'RESERVING' } });
    const res = await respondToOfferAction(null, form({ offerId: 'o1', action: 'ACCEPT' }));
    expect(res).toEqual({ ok: true, key: 'accepted', matchStatus: 'RESERVING' });
    expect(m.respondToOffer).toHaveBeenCalledWith({ userId: 'w1', scopes: [] }, 'o1', 'ACCEPT');
  });

  it('maps PAYOUTS_NOT_ENABLED and CONFLICT on accept', async () => {
    m.respondToOffer.mockRejectedValueOnce(serviceError('PAYOUTS_NOT_ENABLED'));
    expect(resultMessage(await respondToOfferAction(null, form({ offerId: 'o1', action: 'ACCEPT' })))).toBe('Antes de aceptar, configura tus pagos.');
    m.respondToOffer.mockRejectedValueOnce(serviceError('CONFLICT'));
    expect(resultMessage(await respondToOfferAction(null, form({ offerId: 'o1', action: 'ACCEPT' })))).toBe('Esta oferta ya no está disponible.');
  });

  it('declines an offer', async () => {
    expect(await respondToOfferAction(null, form({ offerId: 'o1', action: 'DECLINE' }))).toEqual({ ok: true, key: 'declined' });
    expect(m.respondToOffer).toHaveBeenCalledWith(expect.anything(), 'o1', 'DECLINE');
  });
});
