// Pure unit tests for the scheduled-hours maths (T303). No database.
import { describe, expect, it } from 'vitest';
import { scheduledMinutes, weekStartOf } from './hours';

const PR = 'America/Puerto_Rico'; // UTC-4 all year, no DST
const NY = 'America/New_York';
const d = (iso: string) => new Date(iso);
const range = { from: d('2027-01-01T00:00:00.000Z'), to: d('2027-02-01T00:00:00.000Z') };

describe('scheduledMinutes (America/Puerto_Rico)', () => {
  it('splits a Sunday-night shift across the ISO week boundary: 120 min in each week', () => {
    // Sunday 2027-01-10 22:00 to Monday 2027-01-11 02:00 local (UTC-4)
    const out = scheduledMinutes(
      [{ staffId: 'ana', startAt: d('2027-01-11T02:00:00.000Z'), endAt: d('2027-01-11T06:00:00.000Z') }],
      range,
      PR,
    );
    expect(out).toEqual([
      { staffId: 'ana', weekStart: '2027-01-04', scheduledMinutes: 120 },
      { staffId: 'ana', weekStart: '2027-01-11', scheduledMinutes: 120 },
    ]);
  });

  it('a weekday shift crossing local midnight stays in one week', () => {
    // Tuesday 2027-01-12 22:00 to Wednesday 2027-01-13 02:00 local
    const out = scheduledMinutes(
      [{ staffId: 'ana', startAt: d('2027-01-13T02:00:00.000Z'), endAt: d('2027-01-13T06:00:00.000Z') }],
      range,
      PR,
    );
    expect(out).toEqual([{ staffId: 'ana', weekStart: '2027-01-11', scheduledMinutes: 240 }]);
  });

  it('clips to the range: [from, to) cuts a shift that starts before from', () => {
    // Monday 2027-01-11 10:00 to 14:00 local; the range starts at 12:00 local (16:00Z)
    const out = scheduledMinutes(
      [{ staffId: 'ana', startAt: d('2027-01-11T14:00:00.000Z'), endAt: d('2027-01-11T18:00:00.000Z') }],
      { from: d('2027-01-11T16:00:00.000Z'), to: d('2027-02-01T00:00:00.000Z') },
      PR,
    );
    expect(out).toEqual([{ staffId: 'ana', weekStart: '2027-01-11', scheduledMinutes: 120 }]);
  });

  it('clips at the end of the range (to is exclusive)', () => {
    const out = scheduledMinutes(
      [{ staffId: 'ana', startAt: d('2027-01-11T14:00:00.000Z'), endAt: d('2027-01-11T18:00:00.000Z') }],
      { from: range.from, to: d('2027-01-11T17:00:00.000Z') },
      PR,
    );
    expect(out).toEqual([{ staffId: 'ana', weekStart: '2027-01-11', scheduledMinutes: 180 }]);
  });

  it('sums multiple shifts per staff and sorts by staffId then weekStart; omits zero-length results', () => {
    const out = scheduledMinutes(
      [
        // 'bea' has one shift in week 01-11
        { staffId: 'bea', startAt: d('2027-01-11T14:00:00.000Z'), endAt: d('2027-01-11T14:30:00.000Z') },
        // 'ana': 60 min in week 01-04 (Sunday 23:00-24:00 local) and 90 min in week 01-11 (Tue 60 + Wed 30)
        { staffId: 'ana', startAt: d('2027-01-11T03:00:00.000Z'), endAt: d('2027-01-11T04:00:00.000Z') }, // Sun 23:00-24:00 local
        { staffId: 'ana', startAt: d('2027-01-12T14:00:00.000Z'), endAt: d('2027-01-12T15:00:00.000Z') }, // Tue 10:00-11:00
        { staffId: 'ana', startAt: d('2027-01-13T14:00:00.000Z'), endAt: d('2027-01-13T14:30:00.000Z') }, // Wed 10:00-10:30
        // entirely before the range start: clipped to nothing, so no bucket
        { staffId: 'bea', startAt: d('2026-12-31T14:00:00.000Z'), endAt: d('2027-01-01T00:00:00.000Z') },
      ],
      range,
      PR,
    );
    expect(out).toEqual([
      { staffId: 'ana', weekStart: '2027-01-04', scheduledMinutes: 60 },
      { staffId: 'ana', weekStart: '2027-01-11', scheduledMinutes: 90 },
      { staffId: 'bea', weekStart: '2027-01-11', scheduledMinutes: 30 },
    ]);
  });

  it('returns nothing for an empty shift list', () => {
    expect(scheduledMinutes([], range, PR)).toEqual([]);
  });
});

describe('weekStartOf', () => {
  it('Monday 00:30 local belongs to the week starting that Monday', () => {
    // Monday 2027-01-11 00:30 local = 04:30Z
    expect(weekStartOf(d('2027-01-11T04:30:00.000Z'), PR)).toEqual({
      weekStart: '2027-01-11',
      startsAt: d('2027-01-11T04:00:00.000Z'),
    });
  });

  it('Sunday 23:30 local belongs to the week starting the previous Monday', () => {
    // Sunday 2027-01-10 23:30 local = Monday 2027-01-11 03:30Z
    expect(weekStartOf(d('2027-01-11T03:30:00.000Z'), PR)).toEqual({
      weekStart: '2027-01-04',
      startsAt: d('2027-01-04T04:00:00.000Z'),
    });
  });
});

describe('DST (America/New_York)', () => {
  it('spring forward: Sunday 01:00 to 04:00 local is 2 real hours = 120 min', () => {
    // 2027-03-14 clocks jump 02:00 -> 03:00. 01:00 EST = 06:00Z, 04:00 EDT = 08:00Z
    const out = scheduledMinutes(
      [{ staffId: 'ana', startAt: d('2027-03-14T06:00:00.000Z'), endAt: d('2027-03-14T08:00:00.000Z') }],
      { from: d('2027-03-01T00:00:00.000Z'), to: d('2027-04-01T00:00:00.000Z') },
      NY,
    );
    expect(out).toEqual([{ staffId: 'ana', weekStart: '2027-03-08', scheduledMinutes: 120 }]);
  });

  it('weekStartOf after the change: Monday 2027-03-15 local midnight is 04:00Z (EDT)', () => {
    expect(weekStartOf(d('2027-03-15T12:00:00.000Z'), NY)).toEqual({
      weekStart: '2027-03-15',
      startsAt: d('2027-03-15T04:00:00.000Z'),
    });
  });

  it('a shift spanning Sunday into Monday splits at 04:00Z (local midnight, EDT)', () => {
    // Sunday 2027-03-14 22:00 EDT (02:00Z Monday) to Monday 2027-03-15 06:00 EDT (10:00Z)
    const out = scheduledMinutes(
      [{ staffId: 'ana', startAt: d('2027-03-15T02:00:00.000Z'), endAt: d('2027-03-15T10:00:00.000Z') }],
      { from: d('2027-03-01T00:00:00.000Z'), to: d('2027-04-01T00:00:00.000Z') },
      NY,
    );
    expect(out).toEqual([
      { staffId: 'ana', weekStart: '2027-03-08', scheduledMinutes: 120 },
      { staffId: 'ana', weekStart: '2027-03-15', scheduledMinutes: 360 },
    ]);
  });
});
