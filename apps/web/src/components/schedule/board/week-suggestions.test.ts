// T1602: which shifts "Sugerir semana" plans. Only this week's open shifts (not assigned, not gigs, not cancelled),
// and never one that starts past the 3-month horizon (T1503).
import { describe, expect, it } from 'vitest';
import type { ShiftDto } from '@mesero/contracts';
import { isOpenShift, openWeekShifts, suggestWeek } from './week-suggestions';

const pr = (day: number, hour: number) => new Date(Date.UTC(2026, 11, 7 + day, 4 + hour)).toISOString();
const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];

function shift(over: Partial<ShiftDto> & Pick<ShiftDto, 'id'>): ShiftDto {
  return {
    restaurantId: 'r1',
    staffId: null,
    userId: null,
    staffName: null,
    positionId: 'pos-server',
    positionCode: 'SERVER',
    startAt: pr(1, 10),
    endAt: pr(1, 18),
    status: 'DRAFT',
    source: 'SCHEDULE',
    hourlyRateCents: null,
    note: null,
    version: 1,
    ...over,
  };
}

describe('open shifts for "Sugerir semana" (T1602)', () => {
  it('counts a draft or published shift without a person as open, and nothing else', () => {
    expect(isOpenShift(shift({ id: 'a' }))).toBe(true);
    expect(isOpenShift(shift({ id: 'b', status: 'PUBLISHED' }))).toBe(true);
    expect(isOpenShift(shift({ id: 'c', staffId: 'p1' }))).toBe(false);
    expect(isOpenShift(shift({ id: 'd', status: 'CANCELLED' }))).toBe(false);
    expect(isOpenShift(shift({ id: 'e', source: 'GIG', status: 'PUBLISHED' }))).toBe(false);
  });

  it('only counts the open shifts that start on one of the week days', () => {
    const shifts = [shift({ id: 'in' }), shift({ id: 'next', startAt: pr(8, 10), endAt: pr(8, 18) })];
    expect(openWeekShifts(shifts, DAYS).map((s) => s.id)).toEqual(['in']);
  });

  it('leaves out a shift that starts past the horizon: not planned, counted as beyond the horizon', () => {
    // Tuesday (day 1) and Saturday (day 6) of the week; the horizon is a day key in Puerto Rico.
    const shifts = [shift({ id: 'tue' }), shift({ id: 'sat', startAt: pr(6, 10), endAt: pr(6, 18) })];
    const input = {
      shifts,
      staff: [{ staffId: 'p1', userId: 'u1', displayName: 'Ana', engagement: 'PERMANENT' as const, status: 'ACTIVE' as const }],
      positions: [{ id: 'pos-server', restaurantId: 'r1', code: 'SERVER' as const, name: 'Mesero/a', archived: false }],
      data: { shifts, availability: { people: null, timeOff: [] }, profiles: {}, weekStart: '2026-12-07' },
      days: DAYS,
    };
    // Horizon on the Tuesday: only the Tuesday is planned, the Saturday is past it.
    const plan = suggestWeek({ ...input, horizonDate: '2026-12-08' });
    expect(plan.rows.map((r) => r.shiftId)).toEqual(['tue']);
    expect(plan.unfilled).toEqual([]);
    expect(plan.beyondHorizon).toBe(1);
    // Horizon before the week: nothing is planned.
    const none = suggestWeek({ ...input, horizonDate: '2026-12-06' });
    expect(none.rows).toEqual([]);
    expect(none.beyondHorizon).toBe(2);
  });
});
