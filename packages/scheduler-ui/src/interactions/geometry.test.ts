import { describe, expect, it } from 'vitest';
import { viewDays } from '../time';
import {
  clamp,
  createRange,
  dayIndexOf,
  globalOf,
  gridOf,
  instantOf,
  moveRange,
  pxToMinutes,
  resizeRange,
  snapGlobal,
  targetDayIndex,
  totalMinutes,
} from './geometry';

const TZ = 'America/Puerto_Rico'; // UTC-4, no DST
// Local wall-clock time in the restaurant zone as UTC ISO (PR is UTC-4; Date.UTC rolls the hour past 24).
const loc = (date: string, hhmm: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh + 4, mm)).toISOString();
};

const week = (snap: 15 | 30 = 15, start = 6, end = 26) =>
  gridOf(viewDays('week', '2027-03-04', TZ, start, end), start, end, snap);
const day = (snap: 15 | 30 = 15) => gridOf(viewDays('day', '2027-03-01', TZ, 6, 26), 6, 26, snap);

describe('geometry: pixels and minutes', () => {
  it('maps pixels to visible minutes across the whole week track', () => {
    const g = week();
    expect(totalMinutes(g)).toBe(7 * 20 * 60);
    expect(pxToMinutes(700, 700, g)).toBe(8400);
    expect(pxToMinutes(35, 700, g)).toBe(420);
    expect(pxToMinutes(-35, 700, g)).toBe(-420);
  });

  it('returns 0 for a track without width instead of dividing by zero', () => {
    expect(pxToMinutes(50, 0, week())).toBe(0);
  });

  it('clamp keeps a value inside [lo, hi] and returns lo when the range is empty', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(clamp(5, 10, 0)).toBe(10);
  });

  it('snaps to 15 and to 30 minutes on the global axis', () => {
    expect(snapGlobal(7, week(15))).toBe(0);
    expect(snapGlobal(8, week(15))).toBe(15);
    expect(snapGlobal(22, week(30))).toBe(30);
    expect(snapGlobal(14, week(30))).toBe(0);
  });
});

describe('geometry: locating and converting instants', () => {
  it('gives the global position of a local instant (06:00 Monday is 0, 10:00 is 240)', () => {
    const g = week();
    expect(globalOf(loc('2027-03-01', '06:00'), g)).toBe(0);
    expect(globalOf(loc('2027-03-01', '10:00'), g)).toBe(240);
    expect(globalOf(loc('2027-03-02', '06:00'), g)).toBe(1200);
  });

  it('treats 02:00 (the window end) as the end of the day it closes, not the start of the next one', () => {
    const g = week();
    expect(globalOf(loc('2027-03-02', '02:00'), g)).toBe(1200);
    expect(dayIndexOf(1200, g, 'end')).toBe(0);
    expect(dayIndexOf(1200, g, 'start')).toBe(1);
    expect(instantOf(1200, g, 'end')).toBe(loc('2027-03-02', '02:00'));
    expect(instantOf(1200, g, 'start')).toBe(loc('2027-03-02', '06:00'));
  });

  it('round-trips a window instant through global positions', () => {
    const g = week();
    const iso = loc('2027-03-05', '15:30');
    expect(instantOf(globalOf(iso, g), g)).toBe(iso);
  });

  it('maps instants outside the windows to the nearest column boundary', () => {
    const g = week();
    expect(globalOf(loc('2027-03-01', '04:00'), g)).toBe(0);
    expect(globalOf(loc('2027-03-02', '04:00'), g)).toBe(1200);
    expect(globalOf(loc('2027-03-09', '12:00'), g)).toBe(8400);
  });
});

describe('geometry: target day in week view', () => {
  it('picks the day column a dragged position falls in', () => {
    const g = week();
    expect(targetDayIndex(0, g)).toBe(0);
    expect(targetDayIndex(1199, g)).toBe(0);
    expect(targetDayIndex(1200, g)).toBe(1);
    expect(targetDayIndex(6 * 1200 + 600, g)).toBe(6);
  });

  it('clamps positions past the last column and before the first', () => {
    const g = week();
    expect(targetDayIndex(99999, g)).toBe(6);
    expect(targetDayIndex(-5, g)).toBe(0);
  });
});

describe('geometry: move', () => {
  it('moves in time, snapped to 15 minutes, keeping the duration', () => {
    const g = week(15);
    // 10:00–14:00 Monday; +50 px = +600 min -> 20:00–00:00.
    const out = moveRange(loc('2027-03-01', '10:00'), loc('2027-03-01', '14:00'), pxToMinutes(50, 700, g), g);
    expect(out).toEqual({ start: loc('2027-03-01', '20:00'), end: loc('2027-03-02', '00:00') });
  });

  it('snaps a small move to the nearest 15 minutes (7 min rounds down, 8 min rounds up)', () => {
    const g = week(15);
    const base = [loc('2027-03-01', '10:00'), loc('2027-03-01', '14:00')] as const;
    expect(moveRange(base[0], base[1], 7, g).start).toBe(loc('2027-03-01', '10:00'));
    expect(moveRange(base[0], base[1], 8, g).start).toBe(loc('2027-03-01', '10:15'));
  });

  it('snaps to 30 minutes when asked', () => {
    const g = week(30);
    const out = moveRange(loc('2027-03-01', '10:00'), loc('2027-03-01', '14:00'), 20, g);
    expect(out.start).toBe(loc('2027-03-01', '10:30'));
    expect(out.end).toBe(loc('2027-03-01', '14:30'));
  });

  it('moves across day columns in week view: one day later keeps the local clock time', () => {
    const g = week(15);
    const out = moveRange(loc('2027-03-01', '10:00'), loc('2027-03-01', '14:00'), totalMinutes(g) / 7, g);
    expect(out).toEqual({ start: loc('2027-03-02', '10:00'), end: loc('2027-03-02', '14:00') });
  });

  it('moves back across midnight into the previous day column', () => {
    const g = week(15);
    const out = moveRange(loc('2027-03-02', '10:00'), loc('2027-03-02', '14:00'), -1200, g);
    expect(out).toEqual({ start: loc('2027-03-01', '10:00'), end: loc('2027-03-01', '14:00') });
  });

  it('keeps an overnight shift (18:00–02:00) whole when moved, ending at the window edge', () => {
    const g = week(15);
    const out = moveRange(loc('2027-03-01', '18:00'), loc('2027-03-02', '02:00'), 60, g);
    expect(out).toEqual({ start: loc('2027-03-01', '19:00'), end: loc('2027-03-02', '03:00') });
    const back = moveRange(loc('2027-03-01', '19:00'), loc('2027-03-02', '03:00'), -60, g);
    expect(back).toEqual({ start: loc('2027-03-01', '18:00'), end: loc('2027-03-02', '02:00') });
  });

  it('clamps a move at the start of the visible week to the first window', () => {
    const g = week(15);
    const out = moveRange(loc('2027-03-01', '10:00'), loc('2027-03-01', '14:00'), -99999, g);
    expect(out).toEqual({ start: loc('2027-03-01', '06:00'), end: loc('2027-03-01', '10:00') });
  });

  it('clamps a move past the end of the visible week so the shift stays in the grid', () => {
    const g = week(15);
    const out = moveRange(loc('2027-03-07', '18:00'), loc('2027-03-08', '02:00'), 99999, g);
    expect(out.end).toBe(loc('2027-03-08', '02:00'));
    expect(out.start).toBe(loc('2027-03-07', '18:00'));
  });

  it('works in day view too', () => {
    const g = day(15);
    const out = moveRange(loc('2027-03-01', '10:00'), loc('2027-03-01', '14:00'), 45, g);
    expect(out).toEqual({ start: loc('2027-03-01', '10:45'), end: loc('2027-03-01', '14:45') });
  });
});

describe('geometry: resize', () => {
  const s = loc('2027-03-01', '10:00');
  const e = loc('2027-03-01', '14:00');

  it('changes only the end edge, snapped', () => {
    const g = week(15);
    expect(resizeRange(s, e, 'end', 40, g)).toEqual({ start: s, end: loc('2027-03-01', '14:45') });
  });

  it('changes only the start edge, snapped', () => {
    const g = week(30);
    expect(resizeRange(s, e, 'start', -20, g)).toEqual({ start: loc('2027-03-01', '09:30'), end: e });
  });

  it('never makes the shift shorter than one snap (start edge)', () => {
    const g = week(15);
    expect(resizeRange(s, e, 'start', 9999, g).start).toBe(loc('2027-03-01', '13:45'));
  });

  it('never makes the shift shorter than one snap (end edge)', () => {
    const g = week(30);
    expect(resizeRange(s, e, 'end', -9999, g).end).toBe(loc('2027-03-01', '10:30'));
  });

  it('stops the start edge at the visible timeline start', () => {
    const g = week(15);
    expect(resizeRange(s, e, 'start', -9999, g).start).toBe(loc('2027-03-01', '06:00'));
  });

  it('extends an overnight end exactly to the 02:00 window edge', () => {
    const g = week(15);
    const from = loc('2027-03-01', '22:00');
    const out = resizeRange(from, loc('2027-03-01', '23:00'), 'end', 180, g);
    expect(out.end).toBe(loc('2027-03-02', '02:00'));
  });

  it('returns the untouched edge unchanged (no snapping of host values on the other side)', () => {
    const g = week(15);
    const odd = loc('2027-03-01', '10:07');
    const out = resizeRange(odd, e, 'end', 0, g);
    expect(out.start).toBe(odd);
  });
});

describe('geometry: create', () => {
  // 700 px for 8400 min: 12 min per pixel.
  it('creates the snapped range between two pixel positions', () => {
    const g = week(15);
    expect(createRange(60, 90, 700, g)).toEqual({ start: loc('2027-03-01', '18:00'), end: loc('2027-03-02', '00:00') });
  });

  it('keeps the order when dragged right to left', () => {
    const g = week(15);
    expect(createRange(90, 60, 700, g)).toEqual(createRange(60, 90, 700, g));
  });

  it('rounds each end to the snap, and never returns less than one snap', () => {
    const g = week(15);
    // 5 px = 60 min, 7 px = 84 min -> snap 15: 60 and 90.
    expect(createRange(0, 5, 700, g)).toEqual({ start: loc('2027-03-01', '06:00'), end: loc('2027-03-01', '07:00') });
    expect(createRange(0, 7, 700, g)?.end).toBe(loc('2027-03-01', '07:30'));
    // A tiny drag (1 px = 12 min, rounds to 15 at start and 15 at end) and a zero-length one both give one snap.
    expect(createRange(100, 101, 700, g)).toEqual({ start: loc('2027-03-02', '06:00'), end: loc('2027-03-02', '06:15') });
    expect(createRange(100, 100, 700, g)).toEqual({ start: loc('2027-03-02', '06:00'), end: loc('2027-03-02', '06:15') });
  });

  it('snaps to 30 minutes when asked', () => {
    const g = week(30);
    // 7 px = 84 min -> start 0, end 90 (3 * 30).
    expect(createRange(0, 7, 700, g)?.end).toBe(loc('2027-03-01', '07:30'));
  });

  it('clamps a range dragged past the visible week', () => {
    const g = week(15);
    const out = createRange(650, 9999, 700, g);
    expect(out?.end).toBe(loc('2027-03-08', '02:00'));
  });

  it('returns null without a track width', () => {
    expect(createRange(0, 10, 0, week())).toBeNull();
  });
});
