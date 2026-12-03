import { describe, expect, it } from 'vitest';
import { addDays, assignLanes, formatClock, localInstant, mondayOf, segmentsOf, snapMinutes, viewDays } from './time';

const PR = 'America/Puerto_Rico';

describe('time (restaurant zone, never the browser zone)', () => {
  it('local instants use the given zone: PR is UTC-4, Tokyo UTC+9, regardless of the host zone', () => {
    expect(new Date(localInstant('2027-03-05', 6, PR)).toISOString()).toBe('2027-03-05T10:00:00.000Z');
    expect(new Date(localInstant('2027-03-05', 26, PR)).toISOString()).toBe('2027-03-06T06:00:00.000Z');
    expect(new Date(localInstant('2027-03-05', 9, 'Asia/Tokyo')).toISOString()).toBe('2027-03-05T00:00:00.000Z');
  });

  it('DST is handled by the zone (New York, 2027-03-14 spring forward)', () => {
    const days = viewDays('day', '2027-03-14', 'America/New_York', 0, 24);
    expect(days[0]!.end - days[0]!.start).toBe(23 * 3_600_000);
  });

  it('week view starts on Monday and has 7 windows of 06:00–02:00', () => {
    expect(mondayOf('2027-03-07')).toBe('2027-03-01'); // Sunday → Monday before
    expect(mondayOf('2027-03-01')).toBe('2027-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    const days = viewDays('week', '2027-03-04', PR);
    expect(days.map((d) => d.date)).toEqual(['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07']);
    expect(days.every((d) => d.end - d.start === 20 * 3_600_000)).toBe(true);
  });

  it('an 18:00–02:00 overnight shift is one segment in its day, ending at the window edge', () => {
    const days = viewDays('week', '2027-03-04', PR);
    const segs = segmentsOf('2027-03-05T22:00:00Z', '2027-03-06T06:00:00Z', days); // Fri 18:00–Sat 02:00 local
    expect(segs).toEqual([{ dayIndex: 4, startFrac: 12 / 20, endFrac: 1, clippedStart: false, clippedEnd: false }]);
  });

  it('a 22:00–07:00 shift splits at the view edges into two segments', () => {
    const days = viewDays('week', '2027-03-04', PR);
    const segs = segmentsOf('2027-03-03T02:00:00Z', '2027-03-03T11:00:00Z', days); // Tue 22:00 → Wed 07:00
    expect(segs.map((s) => [s.dayIndex, s.clippedStart, s.clippedEnd])).toEqual([
      [1, false, true],
      [2, true, false],
    ]);
    expect(segs[1]!.endFrac).toBeCloseTo(1 / 20);
  });

  it('snapping and clock formatting', () => {
    expect(snapMinutes(52, 15)).toBe(45);
    expect(snapMinutes(53, 15)).toBe(60);
    expect(snapMinutes(44, 30)).toBe(30);
    expect(formatClock(Date.parse('2027-03-06T06:00:00Z'), PR)).toBe('02:00');
  });

  it("sub-lanes stack a person's overlapping blocks", () => {
    const { lanes, count } = assignLanes([
      { id: 'a', start: 0, end: 10 },
      { id: 'b', start: 5, end: 15 },
      { id: 'c', start: 10, end: 20 },
    ]);
    expect(count).toBe(2);
    expect([lanes.get('a'), lanes.get('b'), lanes.get('c')]).toEqual([0, 1, 0]);
  });
});
