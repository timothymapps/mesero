// T1503: the 3-month scheduling horizon, measured to the end of the Puerto Rico day.
import { describe, expect, it } from 'vitest';
import { addCalendarMonths, horizonDateFromDay, isBeyondHorizon, localDateKey, scheduleHorizonEnd } from './horizon';

describe('scheduling horizon (T1503)', () => {
  // 2026-12-05 08:00 in Puerto Rico (UTC-4).
  const NOW = new Date('2026-12-05T12:00:00Z');

  it('today plus 3 calendar months, as a Puerto Rico day', () => {
    expect(localDateKey(NOW)).toBe('2026-12-05');
    expect(horizonDateFromDay('2026-12-05')).toBe('2027-03-05');
    expect(scheduleHorizonEnd(NOW).toISOString()).toBe('2027-03-06T03:59:59.999Z');
  });

  it('the last allowed day is ok, the next day (Puerto Rico midnight) is refused', () => {
    expect(isBeyondHorizon('2027-03-05T23:59:59.999-04:00', NOW)).toBe(false);
    expect(isBeyondHorizon('2027-03-06T00:00:00.000-04:00', NOW)).toBe(true);
    expect(isBeyondHorizon('2027-03-05T20:00:00-04:00', NOW)).toBe(false);
  });

  it('PR midnight decides the day: 23:30 Dec 4 in Puerto Rico is still Dec 4 (horizon Mar 4)', () => {
    const lateNight = new Date('2026-12-05T03:30:00Z');
    expect(localDateKey(lateNight)).toBe('2026-12-04');
    expect(isBeyondHorizon('2027-03-04T23:59:00-04:00', lateNight)).toBe(false);
    expect(isBeyondHorizon('2027-03-05T00:00:00-04:00', lateNight)).toBe(true);
  });

  it('a start in UTC terms on the next day can still be inside the horizon in Puerto Rico', () => {
    // 2027-03-06T02:00Z is still Mar 5 22:00 in Puerto Rico.
    expect(isBeyondHorizon('2027-03-06T02:00:00Z', NOW)).toBe(false);
    expect(isBeyondHorizon('2027-03-06T04:00:00Z', NOW)).toBe(true);
  });

  it('clamps to the end of a shorter target month (30 Nov + 3 months = 28 Feb, 31 Dec + 3 months = 31 Mar)', () => {
    expect(addCalendarMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addCalendarMonths('2028-11-30', 3)).toBe('2029-02-28');
    expect(addCalendarMonths('2027-11-30', 3)).toBe('2028-02-29');
    expect(addCalendarMonths('2026-12-31', 3)).toBe('2027-03-31');
    expect(addCalendarMonths('2026-12-05', 3)).toBe('2027-03-05');
  });

  it('a Dec 31 today reaches Mar 31 and a Nov 30 today reaches Feb 28', () => {
    expect(scheduleHorizonEnd(new Date('2026-12-31T15:00:00Z')).toISOString()).toBe('2027-04-01T03:59:59.999Z');
    expect(isBeyondHorizon('2027-03-31T23:00:00-04:00', new Date('2026-12-31T15:00:00Z'))).toBe(false);
    expect(isBeyondHorizon('2027-02-28T23:00:00-04:00', new Date('2026-11-30T15:00:00Z'))).toBe(false);
    expect(isBeyondHorizon('2027-03-01T01:00:00-04:00', new Date('2026-11-30T15:00:00Z'))).toBe(true);
  });

  it('accepts a Date or an ISO string and defaults to now', () => {
    expect(isBeyondHorizon(new Date('2030-01-01T00:00:00Z'), NOW)).toBe(true);
    expect(isBeyondHorizon('2030-01-01T00:00:00Z')).toBe(true);
    expect(isBeyondHorizon(new Date())).toBe(false);
  });
});
