import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import { formatWeekRange, localClock, zonedIso } from '../gaps/zone';
import { DEFAULT_TIMES, rangeOf, reasonText, suggestStaff, suggestTimes, valuesFromShift, type Suggestion, type SuggestionData } from './editor';

const shift = (over: Partial<ShiftDto>): ShiftDto => ({
  id: 's',
  restaurantId: 'r',
  staffId: 'p1',
  userId: null,
  staffName: 'Ana',
  positionId: 'pos',
  positionCode: 'SERVER',
  startAt: '2026-12-07T20:00:00.000Z',
  endAt: '2026-12-08T01:00:00.000Z',
  status: 'ASSIGNED',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
  ...over,
});

describe('zone helpers (Puerto Rico)', () => {
  it('converts a local date and clock to UTC and back', () => {
    expect(zonedIso('2026-12-07', '16:00')).toBe('2026-12-07T20:00:00.000Z');
    expect(localClock('2026-12-08T01:30:00.000Z')).toBe('21:30');
  });

  it('formats the toolbar week range', () => {
    expect(formatWeekRange('2026-12-07')).toBe('7–13 dic 2026');
    expect(formatWeekRange('2026-11-30')).toBe('30 nov – 6 dic 2026');
    expect(formatWeekRange('2026-12-28')).toBe('28 dic 2026 – 3 ene 2027');
  });
});

describe('shift editor model', () => {
  it('reads a shift as local form values', () => {
    expect(valuesFromShift(shift({}))).toEqual({ date: '2026-12-07', start: '16:00', end: '21:00', positionId: 'pos', resourceId: 'p1' });
  });

  it('turns the form into instants; an end at or before the start is the next day', () => {
    expect(rangeOf({ date: '2026-12-07', start: '16:00', end: '21:00' })).toEqual({
      start: '2026-12-07T20:00:00.000Z',
      end: '2026-12-08T01:00:00.000Z',
    });
    expect(rangeOf({ date: '2026-12-07', start: '22:00', end: '02:00' })).toEqual({
      start: '2026-12-08T02:00:00.000Z',
      end: '2026-12-08T06:00:00.000Z',
    });
    expect(rangeOf({ date: '2026-12-07', start: '', end: '02:00' })).toBeNull();
    expect(rangeOf({ date: 'x', start: '10:00', end: '12:00' })).toBeNull();
  });

  it('suggests the person’s usual times, else the week’s, else 4–10 p. m.; cancelled shifts do not count', () => {
    const list = [
      shift({ id: 'a', staffId: 'p1' }),
      shift({ id: 'b', staffId: 'p2', startAt: '2026-12-08T14:00:00.000Z', endAt: '2026-12-08T22:00:00.000Z' }),
      shift({ id: 'c', staffId: 'p2', startAt: '2026-12-09T14:00:00.000Z', endAt: '2026-12-09T22:00:00.000Z' }),
      shift({ id: 'x', staffId: 'p3', status: 'CANCELLED' }),
    ];
    expect(suggestTimes(list, 'p1')).toEqual({ start: '16:00', end: '21:00' });
    expect(suggestTimes(list, 'p3')).toEqual({ start: '10:00', end: '18:00' }); // week's most common
    expect(suggestTimes(list, null)).toEqual({ start: '10:00', end: '18:00' });
    expect(suggestTimes([], 'p1')).toEqual(DEFAULT_TIMES);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Sugeridos (T1601)
// ---------------------------------------------------------------------------------------------------------------

// Week of Mon 2027-03-01, Puerto Rico (UTC−4). The slot: Wednesday 5–11 p. m., Mesero.
const WEEK = '2027-03-01';
const WED = { start: '2027-03-03T21:00:00.000Z', end: '2027-03-04T03:00:00.000Z' };
const positions: PositionDto[] = [
  { id: 'pos-server', restaurantId: 'r', code: 'SERVER', name: 'Mesero', archived: false },
  { id: 'pos-cook', restaurantId: 'r', code: 'COOK', name: 'Cocina', archived: false },
];
const member = (id: string, name: string, over: Partial<StaffDto> = {}): StaffDto => ({
  staffId: id,
  userId: `u-${id}`,
  displayName: name,
  engagement: 'PERMANENT',
  status: 'ACTIVE',
  ...over,
});
const team = [
  member('val', 'Valeria'),
  member('ana', 'Ana'),
  member('hec', 'Héctor'),
  member('luis', 'Luis'),
  member('marta', 'Marta'),
  member('old', 'Exempleado', { status: 'ENDED' }),
];
const boardShifts = [
  shift({ id: 'val-tue', staffId: 'val', positionId: 'pos-server', startAt: '2027-03-02T21:00:00.000Z', endAt: '2027-03-03T03:00:00.000Z' }),
  shift({ id: 'val-wed', staffId: 'val', positionId: 'pos-server', startAt: WED.start, endAt: WED.end }),
  shift({ id: 'luis-mon', staffId: 'luis', positionId: 'pos-cook', positionCode: 'COOK', startAt: '2027-03-01T14:00:00.000Z', endAt: '2027-03-01T20:00:00.000Z' }),
  shift({ id: 'marta-x', staffId: 'marta', status: 'CANCELLED', startAt: WED.start, endAt: WED.end }),
];
const evening = { startAt: '2027-03-03T18:00:00.000Z', endAt: '2027-03-04T04:00:00.000Z' };
const data: SuggestionData = {
  shifts: boardShifts,
  weekStart: WEEK,
  availability: {
    people: {
      val: { shared: true, windows: [evening], busy: [] },
      ana: { shared: true, windows: [evening], busy: [] },
      hec: { shared: true, windows: [evening], busy: [{ startAt: '2027-03-03T22:00:00.000Z', endAt: '2027-03-04T02:00:00.000Z' }] },
      luis: { shared: false, windows: [], busy: [] },
      marta: { shared: false, windows: [], busy: [] },
    },
    timeOff: [{ staffId: 'ana', startAt: '2027-03-03T04:00:00.000Z', endAt: '2027-03-04T04:00:00.000Z' }],
  },
  profiles: {
    val: {
      positions: ['SERVER'],
      schedule: { preferredDays: [2], preferredBands: ['DINNER'], maxHoursPerWeek: null, minShiftMinutes: null, maxShiftMinutes: null },
    },
  },
};
const names = (list: readonly Suggestion[]) => list.map((s) => s.name);
const texts = (s: Suggestion | undefined) => s?.reasons.map((r) => r.text);

describe('suggestStaff (T1601)', () => {
  it('ranks active staff for the slot: no time off, not busy, has the position (or none yet); the edited shift is not held against anyone', () => {
    const list = suggestStaff({ positionId: 'pos-server', range: WED, shiftId: 'val-wed' }, team, positions, data);
    // Ana has the day off, Héctor is busy elsewhere, Luis only works Cocina, the former employee is not active.
    expect(names(list)).toEqual(['Valeria', 'Marta']);
    expect(texts(list[0])).toEqual(['Disponible', '6 h esta semana', 'En su horario preferido']);
    expect(texts(list[1])).toEqual(['Sin disponibilidad compartida', 'Sin horas esta semana']);
  });

  it('a new shift at the same time as Valeria’s leaves her out (she is already on one)', () => {
    expect(names(suggestStaff({ positionId: 'pos-server', range: WED }, team, positions, data))).toEqual(['Marta']);
  });

  it('follows the form: another position or no valid range changes or empties the list', () => {
    expect(names(suggestStaff({ positionId: 'pos-cook', range: WED, shiftId: 'val-wed' }, team, positions, data))).toEqual(['Marta', 'Luis']); // Marta has fewer hours
    expect(suggestStaff({ positionId: 'pos-server', range: null }, team, positions, data)).toEqual([]);
    // An archived position missing from the list still works through the edited shift's code.
    const archived = suggestStaff({ positionId: 'pos-gone', positionCode: 'SERVER', range: WED, shiftId: 'val-wed' }, team, positions, data);
    expect(names(archived)).toEqual(['Valeria', 'Marta']);
  });

  it('when Calendar could not be read, nobody is said to have never shared', () => {
    const list = suggestStaff({ positionId: 'pos-server', range: WED, shiftId: 'val-wed' }, team, positions, {
      ...data,
      availability: { people: null, timeOff: [] },
    });
    expect(list.flatMap((s) => s.reasons.map((r) => r.text))).not.toContain('Sin disponibilidad compartida');
  });

  it('reasons carry no data from other restaurants: only fixed phrases and this restaurant’s hours', () => {
    const people = { ...data.availability.people! };
    // Marta shares, and is busy elsewhere for eight hours on Tuesday: not counted as hours, not mentioned.
    people.marta = { shared: true, windows: [evening], busy: [{ startAt: '2027-03-02T12:00:00.000Z', endAt: '2027-03-02T20:00:00.000Z' }] };
    const list = suggestStaff({ positionId: 'pos-server', range: WED, shiftId: 'val-wed' }, team, positions, {
      ...data,
      availability: { ...data.availability, people },
    });
    expect(texts(list.find((s) => s.name === 'Marta'))).toEqual(['Disponible', 'Sin horas esta semana']);
    const allowed =
      /^(Disponible|Sin disponibilidad compartida|Fuera de su disponibilidad|Sin horas esta semana|\d+ h( \d+ min)? esta semana|Pasa su máximo de \d+ h por semana|En su horario preferido|Fuera de su horario preferido|Solo \d+ h( \d+ min)? de descanso)$/;
    for (const s of list) for (const r of s.reasons) expect(r.text).toMatch(allowed);
  });

  it('writes each reason in es-PR with a tone', () => {
    expect(reasonText({ kind: 'over_weekly_max', maxHours: 20 })).toEqual({ text: 'Pasa su máximo de 20 h por semana', tone: 'warn' });
    expect(reasonText({ kind: 'short_rest', minutes: 390 })).toEqual({ text: 'Solo 6 h 30 min de descanso', tone: 'warn' });
    expect(reasonText({ kind: 'hours_this_week', minutes: 720 })).toEqual({ text: '12 h esta semana', tone: 'info' });
    expect(reasonText({ kind: 'outside_preferred_schedule' })).toEqual({ text: 'Fuera de su horario preferido', tone: 'warn' });
    expect(reasonText({ kind: 'not_shared' }, false)).toBeNull();
  });
});
