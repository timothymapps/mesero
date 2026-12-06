// T1505 "Publicar como gig" actions: membership re-checked (OWNER/MANAGER of that restaurant), the shift id and rate in
// cents sent to Marketplace, tenant from the membership (never from the form alone), codes only back.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  requireMembership: vi.fn(),
  createPostingFromShift: vi.fn(),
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
      scopes: [membership.role],
    }),
    marketplace: () => ({ createPostingFromShift: m.createPostingFromShift }),
  };
});

import { AuthzError } from 'server/authz';
import { ServiceError } from 'server/clients';
import { postShiftAsGig, postShiftAsGigAction } from './shift-gig-actions';

const S = '00000000-0000-4000-8000-0000000000f1';
const serviceError = (code: string): Error => new (ServiceError as unknown as new (code: string) => Error)(code);

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe('postShiftAsGig actions (T1505)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER', restaurantId: 'r1', userId: 'u1' } });
    m.createPostingFromShift.mockResolvedValue({ id: 'p1' });
  });

  it('E43: posts that shift at the confirmed rate (cents) with the restaurant as tenant; revalidates schedule and offers', async () => {
    const res = await postShiftAsGigAction(null, form({ restaurantId: 'r1', shiftId: S, rate: '15.50', tipPolicy: 'INDIVIDUAL', note: 'Cubre una baja' }));
    expect(res).toEqual({ ok: true, postingId: 'p1' });
    expect(m.requireMembership).toHaveBeenCalledWith('r1', ['OWNER', 'MANAGER']);
    expect(m.createPostingFromShift).toHaveBeenCalledWith(
      { userId: 'u1', tenantId: 'r1', scopes: ['OWNER'] },
      { restaurantId: 'r1', shiftId: S, hourlyRateCents: 1550, tipPolicyOverride: 'INDIVIDUAL', note: 'Cubre una baja' },
    );
    expect(m.revalidatePath).toHaveBeenCalledWith('/schedule/r1');
    expect(m.revalidatePath).toHaveBeenCalledWith('/offers/r1');
  });

  it('a non-member, staff or other restaurant is FORBIDDEN and nothing is posted', async () => {
    m.requireMembership.mockRejectedValue(new AuthzError('FORBIDDEN'));
    expect(await postShiftAsGig({ restaurantId: 'r2', shiftId: S, hourlyRateCents: 1500 })).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(m.createPostingFromShift).not.toHaveBeenCalled();
  });

  it('a bad rate, shift id, tip policy or note is VALIDATION before any call', async () => {
    expect(await postShiftAsGigAction(null, form({ restaurantId: 'r1', shiftId: S, rate: 'abc' }))).toEqual({ ok: false, code: 'VALIDATION' });
    expect(await postShiftAsGig({ restaurantId: 'r1', shiftId: 'not-an-id', hourlyRateCents: 1500 })).toEqual({ ok: false, code: 'VALIDATION' });
    expect(await postShiftAsGig({ restaurantId: 'r1', shiftId: S, hourlyRateCents: 15.5 })).toEqual({ ok: false, code: 'VALIDATION' });
    expect(await postShiftAsGig({ restaurantId: 'r1', shiftId: S, hourlyRateCents: 1500, tipPolicyOverride: 'X' as never })).toEqual({ ok: false, code: 'VALIDATION' });
    expect(await postShiftAsGig({ restaurantId: 'r1', shiftId: S, hourlyRateCents: 1500, note: 'x'.repeat(501) })).toEqual({ ok: false, code: 'VALIDATION' });
    expect(m.requireMembership).not.toHaveBeenCalled();
    expect(m.createPostingFromShift).not.toHaveBeenCalled();
  });

  it.each(['NOT_FOUND', 'CONFLICT', 'BEYOND_HORIZON', 'RATE_BELOW_MINIMUM', 'FORBIDDEN_TENANT'])('a service %s comes back as its code only', async (code) => {
    m.createPostingFromShift.mockRejectedValue(serviceError(code));
    expect(await postShiftAsGig({ restaurantId: 'r1', shiftId: S, hourlyRateCents: 1500 })).toEqual({ ok: false, code });
  });
});
