import { describe, expect, it } from 'vitest';
import {
  addDays,
  assignLanes,
  durationMinutes,
  formatClock,
  instantAt,
  locate,
  localInstant,
  mondayOf,
  segmentsOf,
  snapIso,
  snapMinutes,
  viewDays,
  viewRange,
} from './time';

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

describe('locate / instantAt / snapIso / viewRange / durationMinutes (T521)', () => {
  const week = viewDays('week', '2027-03-04', PR);

  it('round trip: locate then instantAt returns the same instant', () => {
    const iso = '2027-03-05T14:37:00.000Z'; // Fri 10:37 local
    const loc = locate(iso, week);
    expect(loc).not.toBeNull();
    expect(instantAt(week, loc!.dayIndex, loc!.minutes)).toBe(iso);
  });

  it('an 18:00–02:00 shift locates start at minute 720 and end at 1200 of the same day window', () => {
    const start = locate('2027-03-05T22:00:00Z', week); // Fri 18:00 local
    const end = locate('2027-03-06T06:00:00Z', week); // Sat 02:00 local
    expect(start).toEqual({ dayIndex: 4, minutes: 720 });
    expect(end).toEqual({ dayIndex: 4, minutes: 1200 });
    expect(instantAt(week, 4, 1200)).toBe('2027-03-06T06:00:00.000Z');
  });

  it('week boundary: Sunday 23:00 is day 6 of the week; Monday 05:00 is outside every window', () => {
    expect(locate('2027-03-08T03:00:00Z', week)).toEqual({ dayIndex: 6, minutes: 1020 }); // Sun 23:00 local = 17 h after 06:00
    expect(locate('2027-03-08T09:00:00Z', week)).toBeNull(); // Mon 05:00 local
  });

  it('snapIso to 15 minutes, relative to the day window', () => {
    expect(snapIso('2027-03-05T14:07:00Z', week, 15)).toBe('2027-03-05T14:00:00.000Z'); // 10:07 -> 10:00
    expect(snapIso('2027-03-05T14:08:00Z', week, 15)).toBe('2027-03-05T14:15:00.000Z'); // 10:08 -> 10:15
  });

  it('snapIso to 30 minutes, relative to the day window', () => {
    expect(snapIso('2027-03-05T14:14:00Z', week, 30)).toBe('2027-03-05T14:00:00.000Z'); // 10:14 -> 10:00
    expect(snapIso('2027-03-05T14:16:00Z', week, 30)).toBe('2027-03-05T14:30:00.000Z'); // 10:16 -> 10:30
  });

  it('snapIso outside every window falls back to the UTC epoch minute grid', () => {
    expect(snapIso('2027-03-08T09:07:00Z', week, 15)).toBe('2027-03-08T09:00:00.000Z');
    expect(snapIso('2027-03-08T09:08:00Z', week, 15)).toBe('2027-03-08T09:15:00.000Z');
  });

  it('viewRange for a week spans from Monday 06:00 to the end of Sunday\'s window (7 windows)', () => {
    const range = viewRange('week', '2027-03-04', PR);
    expect(range.start).toBe(week[0]!.start);
    expect(range.end).toBe(week[6]!.end);
    expect(range.end - range.start).toBe(164 * 3_600_000); // 7 * 24h minus the 4h gap from 02:00 to 06:00
  });

  it('durationMinutes: 18:00–02:00 is 480 minutes', () => {
    expect(durationMinutes('2027-03-05T22:00:00Z', '2027-03-06T06:00:00Z')).toBe(480);
  });
});
