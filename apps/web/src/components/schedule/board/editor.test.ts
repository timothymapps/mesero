import type { ShiftDto } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import { formatWeekRange, localClock, zonedIso } from '../gaps/zone';
import { DEFAULT_TIMES, rangeOf, suggestTimes, valuesFromShift } from './editor';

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
