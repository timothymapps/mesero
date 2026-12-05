// T1601 loader: worker profiles of the ACTIVE staff, keyed by staffId, positions and preferences only; advisory.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffDto } from '@mesero/contracts';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({ workerSummaries: vi.fn() }));

vi.mock('server/clients', () => {
  class ServiceError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {
    constructor(readonly service: string, readonly reason: string) {
      super(`${service}: ${reason}`);
    }
  }
  return { ServiceError, ServiceUnavailableError, marketplace: () => ({ workerSummaries: h.workerSummaries }) };
});

const { ServiceUnavailableError } = await import('server/clients');
const { loadStaffProfiles } = await import('./staff-profiles');

const R = '00000000-0000-4000-8000-0000000000a1';
const CTX = { userId: 'owner', tenantId: R, scopes: ['search:read'] };
const member = (n: number, over: Partial<StaffDto> = {}): StaffDto => ({
  staffId: `stf-${n}`,
  userId: `usr-${n}`,
  displayName: `Persona ${n}`,
  engagement: 'PERMANENT',
  status: 'ACTIVE',
  ...over,
});
const schedule = { preferredDays: [4], preferredBands: ['DINNER'], maxHoursPerWeek: 30, minShiftMinutes: null, maxShiftMinutes: 480 };
const summary = (n: number, extra: Record<string, unknown> = {}) => ({
  userId: `usr-${n}`,
  firstName: 'Ana',
  lastInitial: 'R',
  photoUrl: 'https://lh3.googleusercontent.com/a/x',
  positions: ['SERVER'],
  cuisineTypes: [],
  ratingAvg: 4.8,
  ratingCount: 3,
  bio: 'Hola',
  ...extra,
});

describe('loadStaffProfiles (T1601)', () => {
  beforeEach(() => {
    h.workerSummaries.mockReset();
  });

  it('asks Marketplace for the active members only; keeps positions and preferences, nothing else', async () => {
    h.workerSummaries.mockResolvedValue([summary(1, { schedule }), summary(2)]);
    const out = await loadStaffProfiles(CTX, R, [member(1), member(2), member(3, { status: 'ENDED' })]);
    expect(h.workerSummaries).toHaveBeenCalledWith(CTX, { restaurantId: R, userIds: ['usr-1', 'usr-2'] });
    expect(out).toEqual({
      'stf-1': { positions: ['SERVER'], schedule },
      // An older Marketplace without `schedule`: positions only.
      'stf-2': { positions: ['SERVER'], schedule: null },
    });
    expect(JSON.stringify(out)).not.toMatch(/Ana|Hola|googleusercontent|4\.8/);
  });

  it('makes no call without active staff, and returns {} when Marketplace is down', async () => {
    expect(await loadStaffProfiles(CTX, R, [member(1, { status: 'ENDED' })])).toEqual({});
    expect(h.workerSummaries).not.toHaveBeenCalled();
    h.workerSummaries.mockRejectedValue(new ServiceUnavailableError('marketplace', 'timeout'));
    expect(await loadStaffProfiles(CTX, R, [member(1)])).toEqual({});
  });

  it('rethrows anything that is not a service failure', async () => {
    h.workerSummaries.mockRejectedValue(new TypeError('bug'));
    await expect(loadStaffProfiles(CTX, R, [member(1)])).rejects.toThrow('bug');
  });
});
