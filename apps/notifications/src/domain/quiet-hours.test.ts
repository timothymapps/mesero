import { describe, expect, it } from 'vitest';
import { localMinutes, sendAfter } from './quiet-hours';

const PR = 'America/Puerto_Rico'; // UTC-4 all year
// 23:30 in Puerto Rico = 03:30 UTC the next day.
const LATE = new Date('2027-03-07T03:30:20.000Z');
const NOON = new Date('2027-03-06T16:00:00.000Z');

describe('quiet hours', () => {
  it('reads local minutes in the preference time zone', () => {
    expect(localMinutes(LATE, PR)).toBe(23 * 60 + 30);
    expect(localMinutes(NOON, PR)).toBe(12 * 60);
    expect(localMinutes(NOON, 'Not/AZone')).toBe(12 * 60); // unknown zone falls back to Puerto Rico
  });

  it('no window, an empty window or outside the window: send now', () => {
    expect(sendAfter(LATE, null)).toBe(LATE);
    expect(sendAfter(LATE, { quietStart: null, quietEnd: null, timezone: PR })).toBe(LATE);
    expect(sendAfter(LATE, { quietStart: 600, quietEnd: 600, timezone: PR })).toBe(LATE);
    expect(sendAfter(NOON, { quietStart: 22 * 60, quietEnd: 7 * 60, timezone: PR })).toBe(NOON);
  });

  it('a window across midnight holds the message until it ends (07:00 local)', () => {
    const at = sendAfter(LATE, { quietStart: 22 * 60, quietEnd: 7 * 60, timezone: PR });
    expect(at.toISOString()).toBe('2027-03-07T11:00:00.000Z');
  });

  it('a same-day window holds until its end; its end minute is already outside', () => {
    const w = { quietStart: 11 * 60, quietEnd: 13 * 60, timezone: PR };
    expect(sendAfter(NOON, w).toISOString()).toBe('2027-03-06T17:00:00.000Z');
    const atEnd = new Date('2027-03-06T17:00:00.000Z');
    expect(sendAfter(atEnd, w)).toBe(atEnd);
  });
});
