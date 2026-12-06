// T1505 loaders: the staff page keeps only the caller's own time off (so a manager's token, which lists the whole
// restaurant, never shows colleagues' reasons there) and swaps they are part of; swap options are their own upcoming
// published shifts and active colleagues. The owner loader names people and shifts for pending requests.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const w = vi.hoisted(() => ({ listTimeOff: vi.fn(), listSwaps: vi.fn(), listStaff: vi.fn(), listShifts: vi.fn(), getShift: vi.fn() }));
vi.mock('server/clients', () => ({ workforce: () => w }));

const { loadMyRequests, loadPendingRequests } = await import('./load');

const R = 'r1';
const ME = 'stf-andres';
const ANA = 'stf-ana';
const NOW = new Date('2027-03-01T12:00:00.000Z');
const ctx = { userId: 'u-andres', tenantId: R, scopes: [] };
const shift = (id: string, staffId: string | null, over: Record<string, unknown> = {}) => ({
  id,
  restaurantId: R,
  staffId,
  userId: null,
  staffName: null,
  positionId: 'pos',
  positionCode: 'BUSSER',
  startAt: '2027-03-06T21:00:00.000Z',
  endAt: '2027-03-07T03:00:00.000Z',
  status: 'ASSIGNED',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
  ...over,
});
const off = (id: string, staffId: string, status = 'PENDING', reason: string | null = 'privado') => ({
  id,
  restaurantId: R,
  staffId,
  startAt: '2027-03-06T04:00:00.000Z',
  endAt: '2027-03-07T04:00:00.000Z',
  reason,
  status,
});

describe('request loaders (T1505)', () => {
  beforeEach(() => {
    for (const fn of Object.values(w)) fn.mockReset();
    w.listStaff.mockResolvedValue({
      items: [
        { staffId: ME, userId: 'u-andres', displayName: 'Andrés P.', engagement: 'PERMANENT', status: 'ACTIVE' },
        { staffId: ANA, userId: 'u-ana', displayName: 'Ana R.', engagement: 'PERMANENT', status: 'ACTIVE' },
        { staffId: 'stf-old', userId: 'u-old', displayName: 'Ex', engagement: 'PERMANENT', status: 'ENDED' },
      ],
    });
    w.getShift.mockImplementation(async (_c: unknown, id: string) => shift(id, ME));
  });

  it('staff page: only my time off (never a colleague\'s reason), my swaps, my upcoming published shifts, active colleagues', async () => {
    w.listTimeOff.mockResolvedValue({ items: [off('t-mine', ME), off('t-ana', ANA, 'PENDING', 'médico')] });
    w.listSwaps.mockResolvedValue({
      items: [
        { id: 'sw-out', shiftId: 's1', fromStaffId: ME, toStaffId: ANA, status: 'PENDING' },
        { id: 'sw-in', shiftId: 's2', fromStaffId: ANA, toStaffId: ME, status: 'APPROVED' },
        { id: 'sw-other', shiftId: 's3', fromStaffId: ANA, toStaffId: 'stf-old', status: 'PENDING' },
      ],
    });
    w.listShifts.mockResolvedValue({
      items: [shift('s1', ME), shift('s-draft', ME, { status: 'DRAFT' }), shift('s-gig', ME, { source: 'GIG' }), shift('s-ana', ANA)],
      nextCursor: null,
    });
    const data = await loadMyRequests(ctx, R, ME, NOW);
    expect(data.timeOff.map((t) => t.id)).toEqual(['t-mine']);
    expect(JSON.stringify(data)).not.toContain('médico');
    expect(data.swaps.map((s) => [s.swap.id, s.direction, s.otherName])).toEqual([
      ['sw-out', 'out', 'Ana R.'],
      ['sw-in', 'in', 'Ana R.'],
    ]);
    expect(data.shifts.map((s) => s.id)).toEqual(['s1']);
    expect(data.colleagues).toEqual([{ id: ANA, label: 'Ana R.' }]);
    expect(w.listShifts).toHaveBeenCalledWith(ctx, expect.objectContaining({ restaurantId: R, staffId: ME }));
  });

  it('owner page: pending requests with names and shift labels; an unreadable shift is "Turno no disponible"', async () => {
    w.listTimeOff.mockResolvedValue({ items: [off('t-ana', ANA)] });
    w.listSwaps.mockResolvedValue({ items: [{ id: 'sw', shiftId: 's-gone', fromStaffId: ME, toStaffId: ANA, status: 'PENDING' }] });
    w.getShift.mockRejectedValue(new Error('404'));
    const data = await loadPendingRequests(ctx, R);
    expect(w.listTimeOff).toHaveBeenCalledWith(ctx, { restaurantId: R, status: 'PENDING' });
    expect(data.timeOff).toEqual([{ request: off('t-ana', ANA), name: 'Ana R.' }]);
    expect(data.swaps[0]).toMatchObject({ fromName: 'Andrés P.', toName: 'Ana R.', shiftLabel: 'Turno no disponible' });
  });
});
