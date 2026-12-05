// T1600 loader: shared availability only (unshared → none), approved days off without reasons, advisory failures.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffDto } from '@mesero/contracts';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  teamAvailability: vi.fn(),
  listTimeOff: vi.fn(),
}));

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
    calendar: () => ({ teamAvailability: h.teamAvailability }),
    workforce: () => ({ listTimeOff: h.listTimeOff }),
  };
});

const { ServiceUnavailableError } = await import('server/clients');
const { loadWeekAvailability } = await import('./week-availability');

const R = '00000000-0000-4000-8000-0000000000a1';
const CTX = { userId: 'owner', tenantId: R, scopes: ['availability:read', 'shifts:read'] };
const FROM = '2027-03-01T04:00:00.000Z';
const TO = '2027-03-08T04:00:00.000Z';
const WIN = { startAt: '2027-03-03T14:00:00.000Z', endAt: '2027-03-04T04:00:00.000Z' };

const member = (n: number, over: Partial<StaffDto> = {}): StaffDto => ({
  staffId: `stf-${n}`,
  userId: `usr-${n}`,
  displayName: `Persona ${n}`,
  engagement: 'PERMANENT',
  status: 'ACTIVE',
  ...over,
});

describe('loadWeekAvailability (T1600)', () => {
  beforeEach(() => {
    h.teamAvailability.mockReset();
    h.listTimeOff.mockReset();
    h.listTimeOff.mockResolvedValue({ items: [] });
  });

  it('asks Calendar for the active staff of this restaurant and week; keys the answer by staffId', async () => {
    h.teamAvailability.mockResolvedValue({
      people: [
        { userId: 'usr-1', shared: true, windows: [WIN], busy: [] },
        { userId: 'usr-2', shared: false, windows: [], busy: [] },
      ],
    });
    const res = await loadWeekAvailability(CTX, R, [member(1), member(2), member(3, { status: 'ENDED' })], FROM, TO);
    expect(h.teamAvailability).toHaveBeenCalledWith(CTX, { restaurantId: R, userIds: ['usr-1', 'usr-2'], startAt: FROM, endAt: TO });
    expect(res.people).toEqual({
      'stf-1': { shared: true, windows: [WIN], busy: [] },
      'stf-2': { shared: false, windows: [], busy: [] },
    });
    expect(res.incomplete).toBe(false);
  });

  it('unshared people carry nothing even if a response slipped some data in', async () => {
    h.teamAvailability.mockResolvedValue({ people: [{ userId: 'usr-1', shared: false, windows: [WIN], busy: [WIN] }] });
    const res = await loadWeekAvailability(CTX, R, [member(1)], FROM, TO);
    expect(res.people).toEqual({ 'stf-1': { shared: false, windows: [], busy: [] } });
  });

  it('calls Calendar in chunks of 100 people', async () => {
    h.teamAvailability.mockImplementation(async (_ctx, body: { userIds: string[] }) => ({
      people: body.userIds.map((userId) => ({ userId, shared: false, windows: [], busy: [] })),
    }));
    const staff = Array.from({ length: 150 }, (_, i) => member(i));
    const res = await loadWeekAvailability(CTX, R, staff, FROM, TO);
    expect(h.teamAvailability).toHaveBeenCalledTimes(2);
    expect(h.teamAvailability.mock.calls.map((c) => (c[1] as { userIds: string[] }).userIds.length)).toEqual([100, 50]);
    expect(Object.keys(res.people ?? {})).toHaveLength(150);
  });

  it('approved days off of the week, without the reason', async () => {
    h.teamAvailability.mockResolvedValue({ people: [] });
    h.listTimeOff.mockResolvedValue({
      items: [{ id: 'to-1', restaurantId: R, staffId: 'stf-1', startAt: FROM, endAt: TO, reason: 'viaje', status: 'APPROVED' }],
    });
    const res = await loadWeekAvailability(CTX, R, [member(1)], FROM, TO);
    expect(h.listTimeOff).toHaveBeenCalledWith(CTX, { restaurantId: R, status: 'APPROVED', from: FROM, to: TO });
    expect(res.timeOff).toEqual([{ staffId: 'stf-1', startAt: FROM, endAt: TO }]);
    expect(JSON.stringify(res)).not.toContain('viaje');
  });

  it('a service that cannot be read leaves that part out and marks the result incomplete', async () => {
    h.teamAvailability.mockRejectedValue(new ServiceUnavailableError('calendar', 'timeout'));
    const res = await loadWeekAvailability(CTX, R, [member(1)], FROM, TO);
    expect(res).toEqual({ people: null, timeOff: [], incomplete: true });
  });

  it('a programming error is not swallowed', async () => {
    h.teamAvailability.mockRejectedValue(new TypeError('boom'));
    await expect(loadWeekAvailability(CTX, R, [member(1)], FROM, TO)).rejects.toThrow('boom');
  });
});
