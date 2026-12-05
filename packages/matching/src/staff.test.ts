// rankStaff (T1601): each hard rule excludes, each soft rule orders and explains, ties stay in input order.
import { describe, expect, it } from 'vitest';
import { DEFAULT_STAFF_CONFIG, rankStaff, STAFF_WEIGHTS, staffHardCheck, type StaffCandidate, type StaffSlot } from './index';

// Monday 2026-12-07, 5–11 p. m. in Puerto Rico (UTC−4): DINNER band, 6 h.
const SLOT: StaffSlot = {
  positionId: 'pos-server',
  positionCode: 'SERVER',
  startAt: '2026-12-07T21:00:00.000Z',
  endAt: '2026-12-08T03:00:00.000Z',
  week: { startAt: '2026-12-07T04:00:00.000Z', endAt: '2026-12-14T04:00:00.000Z' },
};
const COVERING = [{ startAt: '2026-12-07T19:00:00.000Z', endAt: '2026-12-08T04:00:00.000Z' }];

const person = (id: string, over: Partial<StaffCandidate> = {}): StaffCandidate => ({
  id,
  positionIds: [],
  positionCodes: [],
  shifts: [],
  timeOff: [],
  availability: COVERING,
  busy: [],
  prefs: null,
  ...over,
});
const ids = (list: readonly { candidate: StaffCandidate }[]) => list.map((r) => r.candidate.id);
const reasonsOf = (c: StaffCandidate) => rankStaff(SLOT, [c]).ranked[0]!.reasons;

describe('rankStaff hard rules', () => {
  it('position: someone with other positions only is left out; by board id or profile code passes; none known passes', () => {
    expect(staffHardCheck(SLOT, person('a', { positionIds: ['pos-cook'] }))).toBe('position');
    expect(staffHardCheck(SLOT, person('b', { positionCodes: ['COOK'] }))).toBe('position');
    expect(staffHardCheck(SLOT, person('c', { positionIds: ['pos-server'] }))).toBeNull();
    expect(staffHardCheck(SLOT, person('d', { positionIds: ['pos-cook'], positionCodes: ['SERVER'] }))).toBeNull();
    expect(staffHardCheck(SLOT, person('e'))).toBeNull();
  });

  it('time_off: an approved day off overlapping the slot excludes', () => {
    const off = { startAt: '2026-12-07T04:00:00.000Z', endAt: '2026-12-08T04:00:00.000Z' };
    expect(staffHardCheck(SLOT, person('a', { timeOff: [off] }))).toBe('time_off');
    // Touching the slot's start (half-open) does not overlap.
    expect(staffHardCheck(SLOT, person('b', { timeOff: [{ startAt: off.startAt, endAt: SLOT.startAt }] }))).toBeNull();
  });

  it('busy: another shift here or busy time elsewhere at that hour excludes', () => {
    const clash = { startAt: '2026-12-07T23:00:00.000Z', endAt: '2026-12-08T01:00:00.000Z' };
    expect(staffHardCheck(SLOT, person('a', { shifts: [clash] }))).toBe('busy');
    expect(staffHardCheck(SLOT, person('b', { busy: [clash] }))).toBe('busy');
  });

  it('rules apply in order (position, time off, busy) and excluded people keep input order', () => {
    const off = { startAt: SLOT.startAt, endAt: SLOT.endAt };
    const out = rankStaff(SLOT, [
      person('busy', { busy: [off] }),
      person('ok'),
      person('both', { positionCodes: ['COOK'], timeOff: [off], busy: [off] }),
      person('off', { timeOff: [off], busy: [off] }),
    ]);
    expect(ids(out.ranked)).toEqual(['ok']);
    expect(out.excluded.map((e) => [e.candidate.id, e.failed])).toEqual([
      ['busy', 'busy'],
      ['both', 'position'],
      ['off', 'time_off'],
    ]);
  });
});

describe('rankStaff soft rules', () => {
  it('availability: covering first, never shared next, shared but not covering last; each says why', () => {
    const out = rankStaff(SLOT, [
      person('outside', { availability: [{ startAt: '2026-12-07T12:00:00.000Z', endAt: '2026-12-07T20:00:00.000Z' }] }),
      person('unshared', { availability: null }),
      person('covered'),
    ]);
    expect(ids(out.ranked)).toEqual(['covered', 'unshared', 'outside']);
    expect(out.ranked.map((r) => r.reasons[0])).toEqual([{ kind: 'available' }, { kind: 'not_shared' }, { kind: 'outside_availability' }]);
  });

  it('hours: fewest hours this week first; the hours are always a reason; other weeks do not count', () => {
    const tuesday = { startAt: '2026-12-08T14:00:00.000Z', endAt: '2026-12-08T20:00:00.000Z' }; // 6 h
    const thursday = { startAt: '2026-12-10T14:00:00.000Z', endAt: '2026-12-10T20:00:00.000Z' }; // 6 h
    const lastWeek = { startAt: '2026-12-01T14:00:00.000Z', endAt: '2026-12-01T20:00:00.000Z' };
    const out = rankStaff(SLOT, [
      person('twelve', { shifts: [tuesday, thursday] }),
      person('six', { shifts: [thursday, lastWeek] }),
      person('none'),
    ]);
    expect(ids(out.ranked)).toEqual(['none', 'six', 'twelve']);
    expect(out.ranked.map((r) => r.weekMinutes)).toEqual([0, 360, 720]);
    expect(out.ranked[2]!.reasons).toContainEqual({ kind: 'hours_this_week', minutes: 720 });
  });

  it('hours: going over the weekly maximum is flagged and ranks below someone under it', () => {
    const week = [
      { startAt: '2026-12-08T14:00:00.000Z', endAt: '2026-12-08T20:00:00.000Z' },
      { startAt: '2026-12-10T14:00:00.000Z', endAt: '2026-12-10T20:00:00.000Z' },
    ];
    const prefs = { preferredDays: [], preferredBands: [], maxHoursPerWeek: 16, minShiftMinutes: null, maxShiftMinutes: null };
    const capped = person('capped', { shifts: week, prefs }); // 12 h + 6 h > 16 h
    expect(reasonsOf(capped)).toContainEqual({ kind: 'over_weekly_max', maxHours: 16 });
    const fine = person('fine', { shifts: week, prefs: { ...prefs, maxHoursPerWeek: 18 } }); // exactly 18 h is fine
    expect(reasonsOf(fine).some((r) => r.kind === 'over_weekly_max')).toBe(false);
    expect(ids(rankStaff(SLOT, [capped, fine]).ranked)).toEqual(['fine', 'capped']);
  });

  it('preference: day, band and length all met → preferred; any missed → outside; no profile or none set is neutral', () => {
    const base = { maxHoursPerWeek: null, minShiftMinutes: null, maxShiftMinutes: null };
    const fits = person('fits', { prefs: { ...base, preferredDays: [0], preferredBands: ['DINNER'], minShiftMinutes: 240, maxShiftMinutes: 480 } });
    const wrongDay = person('wrongDay', { prefs: { ...base, preferredDays: [5, 6], preferredBands: ['DINNER'] } });
    const tooLong = person('tooLong', { prefs: { ...base, preferredDays: [], preferredBands: [], maxShiftMinutes: 300 } });
    const noPrefs = person('noPrefs', { prefs: { ...base, preferredDays: [], preferredBands: [] } });
    const noProfile = person('noProfile');
    expect(reasonsOf(fits)).toContainEqual({ kind: 'preferred_schedule' });
    expect(reasonsOf(wrongDay)).toContainEqual({ kind: 'outside_preferred_schedule' });
    expect(reasonsOf(tooLong)).toContainEqual({ kind: 'outside_preferred_schedule' });
    for (const c of [noPrefs, noProfile]) {
      expect(reasonsOf(c).some((r) => r.kind === 'preferred_schedule' || r.kind === 'outside_preferred_schedule')).toBe(false);
    }
    // Half of wrongDay's preferences fit, which scores like no preference at all: those two tie and keep input order.
    expect(ids(rankStaff(SLOT, [tooLong, noProfile, wrongDay, fits]).ranked)).toEqual(['fits', 'noProfile', 'wrongDay', 'tooLong']);
  });

  it('rest: a short gap since the last shift (or until the next) is flagged with the minutes and ranks lower', () => {
    const morning = { startAt: '2026-12-07T13:00:00.000Z', endAt: '2026-12-07T18:00:00.000Z' }; // ends 3 h before
    const early = { startAt: '2026-12-07T10:00:00.000Z', endAt: '2026-12-07T13:00:00.000Z' }; // ends 8 h before
    const tired = person('tired', { shifts: [morning] });
    const rested = person('rested', { shifts: [early] });
    expect(reasonsOf(tired)).toContainEqual({ kind: 'short_rest', minutes: 180 });
    expect(reasonsOf(rested).some((r) => r.kind === 'short_rest')).toBe(false);
    const nextDay = { startAt: '2026-12-08T07:00:00.000Z', endAt: '2026-12-08T12:00:00.000Z' }; // 4 h after
    expect(reasonsOf(person('opener', { shifts: [nextDay] }))).toContainEqual({ kind: 'short_rest', minutes: 240 });
    // Same 5 h this week each, so rest alone decides the order.
    const tiredSame = person('tiredSame', { shifts: [morning] });
    const restedSame = person('restedSame', { shifts: [{ startAt: '2026-12-07T08:00:00.000Z', endAt: '2026-12-07T13:00:00.000Z' }] });
    expect(ids(rankStaff(SLOT, [tiredSame, restedSame]).ranked)).toEqual(['restedSame', 'tiredSame']);
  });

  it('reasons come in a fixed order: availability, hours, weekly max, preference, rest', () => {
    const c = person('all', {
      availability: null,
      shifts: [{ startAt: '2026-12-07T13:00:00.000Z', endAt: '2026-12-07T19:00:00.000Z' }],
      prefs: { preferredDays: [3], preferredBands: [], maxHoursPerWeek: 10, minShiftMinutes: null, maxShiftMinutes: null },
    });
    expect(reasonsOf(c).map((r) => r.kind)).toEqual(['not_shared', 'hours_this_week', 'over_weekly_max', 'outside_preferred_schedule', 'short_rest']);
  });
});

describe('rankStaff ordering', () => {
  it('ties keep input order, and the same input gives the same output', () => {
    const list = [person('b'), person('a'), person('c')];
    const first = rankStaff(SLOT, list);
    expect(ids(first.ranked)).toEqual(['b', 'a', 'c']);
    expect(rankStaff(SLOT, list)).toEqual(first);
  });

  it('weights sum to 1 and a perfect fit scores 1', () => {
    const w = STAFF_WEIGHTS;
    expect(w.availability + w.hours + w.preference + w.rest).toBeCloseTo(1, 10);
    expect(DEFAULT_STAFF_CONFIG.weights).toBe(STAFF_WEIGHTS);
    const perfect = person('p', { prefs: { preferredDays: [0], preferredBands: ['DINNER'], maxHoursPerWeek: null, minShiftMinutes: null, maxShiftMinutes: null } });
    expect(rankStaff(SLOT, [perfect]).ranked[0]!.score).toBe(1);
  });

  it('carries no other restaurant data: busy time elsewhere only excludes, it never shows up in hours or reasons', () => {
    const elsewhere = { startAt: '2026-12-08T14:00:00.000Z', endAt: '2026-12-08T22:00:00.000Z' };
    const r = rankStaff(SLOT, [person('a', { busy: [elsewhere] })]).ranked[0]!;
    expect(r.weekMinutes).toBe(0);
    expect(r.reasons).toEqual([{ kind: 'available' }, { kind: 'hours_this_week', minutes: 0 }]);
  });
});
