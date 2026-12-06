import { describe, expect, it } from 'vitest';
import { groupOpenShifts, type GapDay, type GapItem, type GapShift } from './group';
import { currentWeekStart, parseWeekParam, weekBounds, zonedMidnightIso } from './zone';

// Week of Monday 2026-12-07 in Puerto Rico (UTC-4, no DST). Local 22:00 Mon = 02:00Z Tue.
const WEEK = '2026-12-07';

function dayOf(days: GapDay[], date: string): GapItem[] {
  return days.find((d) => d.date === date)?.items ?? [];
}

function shift(overrides: Partial<GapShift> & Pick<GapShift, 'id' | 'startAt' | 'endAt'>): GapShift {
  return {
    staffId: null,
    status: 'PUBLISHED',
    positionId: 'pos-server',
    positionCode: 'SERVER',
    ...overrides,
  } as GapShift;
}

describe('groupOpenShifts', () => {
  it('groups an overnight 22:00–02:00 open shift under its start day', () => {
    const days = groupOpenShifts(
      [shift({ id: 'night', startAt: '2026-12-08T02:00:00.000Z', endAt: '2026-12-08T06:00:00.000Z' })],
      WEEK,
    );
    expect(days.map((d) => d.date)).toEqual(['2026-12-07']);
    expect(dayOf(days, '2026-12-07').map((i) => i.id)).toEqual(['night']);
  });

  it('excludes assigned shifts and cancelled shifts', () => {
    const days = groupOpenShifts(
      [
        shift({ id: 'open', startAt: '2026-12-09T14:00:00.000Z', endAt: '2026-12-09T18:00:00.000Z' }),
        shift({ id: 'assigned', staffId: 'staff-1', startAt: '2026-12-09T14:00:00.000Z', endAt: '2026-12-09T18:00:00.000Z' }),
        shift({
          id: 'cancelled',
          status: 'CANCELLED',
          startAt: '2026-12-09T14:00:00.000Z',
          endAt: '2026-12-09T18:00:00.000Z',
        }),
      ],
      WEEK,
    );
    expect(days.flatMap((d) => d.items.map((i) => i.id))).toEqual(['open']);
  });

  it('orders days Monday first, shifts by start time, and uses the position name or code label', () => {
    const days = groupOpenShifts(
      [
        shift({ id: 'sun-late', startAt: '2026-12-13T20:00:00.000Z', endAt: '2026-12-14T00:00:00.000Z', positionId: 'p-cook', positionCode: 'COOK' }),
        shift({ id: 'mon-late', startAt: '2026-12-07T23:00:00.000Z', endAt: '2026-12-08T01:00:00.000Z' }),
        shift({ id: 'mon-early', startAt: '2026-12-07T13:00:00.000Z', endAt: '2026-12-07T17:00:00.000Z' }),
      ],
      WEEK,
      { 'pos-server': 'Mesero de salón' },
    );
    expect(days.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-13']);
    expect(dayOf(days, '2026-12-07').map((i) => i.id)).toEqual(['mon-early', 'mon-late']);
    expect(dayOf(days, '2026-12-07')[0]?.positionName).toBe('Mesero de salón');
    expect(dayOf(days, '2026-12-13')[0]?.positionName).toBe('Cocinero/a');
  });

  it('drops shifts that start outside the selected week', () => {
    const days = groupOpenShifts(
      // Starts Sunday 2026-12-06 22:00 local, overlapping into the week.
      [shift({ id: 'prev', startAt: '2026-12-07T02:00:00.000Z', endAt: '2026-12-07T06:00:00.000Z' })],
      WEEK,
    );
    expect(days).toEqual([]);
  });
});

describe('week helpers', () => {
  it('starts the Puerto Rico week at local midnight Monday', () => {
    expect(zonedMidnightIso(WEEK)).toBe('2026-12-07T04:00:00.000Z');
    expect(weekBounds(WEEK).to).toBe('2026-12-14T04:00:00.000Z');
    expect(weekBounds(WEEK).days).toHaveLength(7);
  });

  it('reads the current week in Puerto Rico time (Sunday night is still the previous week)', () => {
    // Sunday 2026-12-13 23:00 local is Monday 2026-12-14 03:00Z.
    expect(currentWeekStart(new Date('2026-12-14T03:00:00.000Z'))).toBe('2026-12-07');
    // Monday 2026-12-14 01:00 local is Monday 05:00Z.
    expect(currentWeekStart(new Date('2026-12-14T05:00:00.000Z'))).toBe('2026-12-14');
  });

  it('parses ?week= and snaps non-Monday dates to their Monday', () => {
    expect(parseWeekParam('2026-12-09')).toBe('2026-12-07');
    expect(parseWeekParam('2026-02-30')).toBeUndefined();
    expect(parseWeekParam('nope')).toBeUndefined();
    expect(parseWeekParam(undefined)).toBeUndefined();
  });
});
