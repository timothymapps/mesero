// T1505: time off dates are whole Puerto Rico days, last day included.
import { describe, expect, it } from 'vitest';
import { formatTimeOffDays, MAX_TIME_OFF_DAYS, timeOffWindow } from './dates';

describe('time off dates', () => {
  it('one day is 00:00 to 00:00 the next day, Puerto Rico (UTC−4)', () => {
    expect(timeOffWindow('2027-03-06', '2027-03-06')).toEqual({ startAt: '2027-03-06T04:00:00.000Z', endAt: '2027-03-07T04:00:00.000Z' });
  });

  it('reversed, malformed or too long ranges are refused', () => {
    expect(timeOffWindow('2027-03-07', '2027-03-06')).toBeNull();
    expect(timeOffWindow('2027-02-30', '2027-03-06')).toBeNull();
    expect(timeOffWindow('2027-03-01', '2027-03-01')).not.toBeNull();
    const last = new Date(Date.UTC(2027, 2, MAX_TIME_OFF_DAYS)).toISOString().slice(0, 10);
    expect(timeOffWindow('2027-03-01', last)).not.toBeNull();
    const over = new Date(Date.UTC(2027, 2, MAX_TIME_OFF_DAYS + 1)).toISOString().slice(0, 10);
    expect(timeOffWindow('2027-03-01', over)).toBeNull();
  });

  it('shows one day or a range of days', () => {
    expect(formatTimeOffDays('2027-03-06T04:00:00.000Z', '2027-03-07T04:00:00.000Z')).toBe('sábado, 6 de marzo');
    expect(formatTimeOffDays('2027-03-06T04:00:00.000Z', '2027-03-08T04:00:00.000Z')).toBe('sábado, 6 de marzo – domingo, 7 de marzo');
  });
});
