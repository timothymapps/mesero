// planWeek (T1602): the suggested week. Fair spread, no overlaps, weekly max, unfilled, hardest first, deterministic.
import { describe, expect, it } from 'vitest';
import { planWeek, type StaffCandidate, type WeekShift } from './index';

// Week of Monday 2026-12-07 in Puerto Rico (UTC−4). Day 0 is Monday. `hour` is Puerto Rico wall-clock hour.
const at = (day: number, hour: number) => new Date(Date.UTC(2026, 11, 7 + day, 4 + hour)).toISOString();
const WEEK = { startAt: at(0, 0), endAt: at(7, 0) };
const ALL_WEEK = [{ startAt: at(0, 0), endAt: at(7, 0) }];

const shift = (id: string, day: number, from: number, to: number, positionCode = 'SERVER', positionId = 'pos-server'): WeekShift => ({
  id,
  positionId,
  positionCode,
  startAt: at(day, from),
  endAt: at(day, to),
});

const person = (id: string, over: Partial<StaffCandidate> = {}): StaffCandidate => ({
  id,
  positionIds: ['pos-server'],
  positionCodes: [],
  shifts: [],
  timeOff: [],
  availability: ALL_WEEK,
  busy: [],
  prefs: null,
  ...over,
});

/** Every pair of proposals for one person must not overlap. */
function assertNoOverlaps(shifts: readonly WeekShift[], proposals: { shiftId: string; userId: string }[]) {
  const byId = new Map(shifts.map((s) => [s.id, s] as const));
  for (const a of proposals) {
    for (const b of proposals) {
      if (a === b || a.userId !== b.userId) continue;
      const sa = byId.get(a.shiftId)!;
      const sb = byId.get(b.shiftId)!;
      const overlap = Date.parse(sa.startAt) < Date.parse(sb.endAt) && Date.parse(sb.startAt) < Date.parse(sa.endAt);
      expect(overlap, `${a.shiftId} and ${b.shiftId} both go to ${a.userId} and overlap`).toBe(false);
    }
  }
}

describe('planWeek', () => {
  it('fair spread: two equal people split the work, the first one taking the first shift by start time', () => {
    const shifts = [shift('mon', 0, 10, 14), shift('tue', 1, 10, 14)];
    const plan = planWeek({ shifts, candidates: [person('a'), person('b')], week: WEEK });
    expect(plan.proposals.map((p) => [p.shiftId, p.userId])).toEqual([
      ['mon', 'a'],
      ['tue', 'b'],
    ]);
    expect(plan.unfilled).toEqual([]);
  });

  it('spreads by hours: the second shift goes to the person with fewer hours already this week', () => {
    // a already has 10 h this week; b has none. A new 4 h shift goes to b even though a ranks first on the other rules.
    const existing = { startAt: at(3, 10), endAt: at(3, 20) };
    const plan = planWeek({
      shifts: [shift('new', 1, 10, 14)],
      candidates: [person('a', { shifts: [existing] }), person('b')],
      week: WEEK,
    });
    expect(plan.proposals[0]).toMatchObject({ shiftId: 'new', userId: 'b' });
  });

  it('no overlaps within the proposal: an overlapping shift goes to someone else or is unfilled', () => {
    const shifts = [shift('a1', 0, 10, 16), shift('a2', 0, 14, 20), shift('a3', 0, 18, 22)];
    const plan = planWeek({ shifts, candidates: [person('a'), person('b')], week: WEEK });
    expect(plan.unfilled).toEqual([]);
    assertNoOverlaps(shifts, plan.proposals);
    // The two that overlap each other must be with different people.
    const who = Object.fromEntries(plan.proposals.map((p) => [p.shiftId, p.userId]));
    expect(who.a1).not.toBe(who.a2);
  });

  it('no overlaps within the proposal: with one person, the overlapping shift is left unfilled', () => {
    const shifts = [shift('first', 0, 10, 16), shift('clash', 0, 14, 20)];
    const plan = planWeek({ shifts, candidates: [person('a')], week: WEEK });
    expect(plan.proposals.map((p) => p.shiftId)).toEqual(['first']);
    expect(plan.unfilled).toEqual(['clash']);
    assertNoOverlaps(shifts, plan.proposals);
  });

  it('weekly max respected: a shift that would pass the maximum with the proposed hours is not proposed', () => {
    // a has 6 h and a 6 h cap: a 4 h shift would make 10 h. b has no cap and takes it.
    const existing = { startAt: at(3, 10), endAt: at(3, 16) };
    const capped = person('a', { shifts: [existing], prefs: { preferredDays: [], preferredBands: [], maxHoursPerWeek: 6, minShiftMinutes: null, maxShiftMinutes: null } });
    const plan = planWeek({ shifts: [shift('four', 1, 10, 14)], candidates: [capped, person('b')], week: WEEK });
    expect(plan.proposals).toEqual([expect.objectContaining({ shiftId: 'four', userId: 'b' })]);
  });

  it('weekly max respected: with only capped people, the shift is unfilled; a shift that fits the cap is proposed', () => {
    const existing = { startAt: at(3, 10), endAt: at(3, 16) };
    const capped = person('a', { shifts: [existing], prefs: { preferredDays: [], preferredBands: [], maxHoursPerWeek: 8, minShiftMinutes: null, maxShiftMinutes: null } });
    const plan = planWeek({ shifts: [shift('four', 1, 10, 14), shift('two', 2, 10, 12)], candidates: [capped], week: WEEK });
    expect(plan.proposals.map((p) => [p.shiftId, p.userId])).toEqual([['two', 'a']]);
    expect(plan.unfilled).toEqual(['four']);
  });

  it('unfilled listed: a shift no one can take (no one has the position) is in unfilled, not in proposals', () => {
    const cook = shift('cook', 0, 10, 16, 'COOK', 'pos-cook');
    const plan = planWeek({ shifts: [cook, shift('server', 0, 10, 16)], candidates: [person('a')], week: WEEK });
    expect(plan.proposals.map((p) => p.shiftId)).toEqual(['server']);
    expect(plan.unfilled).toEqual(['cook']);
  });

  it('hardest first: a shift only one person can do is placed before one that ranks them first, so nobody is left out', () => {
    // bar (Tue 12–18) only p can do (p has the bartender position; q does not). srv (Tue 10–14) both can do, and p
    // ranks first for it (covering availability beats not shared). Hardest first gives bar to p and srv to q.
    const bar = shift('bar', 1, 12, 18, 'BARTENDER', 'pos-bar');
    const srv = shift('srv', 1, 10, 14);
    const p = person('p', { positionIds: ['pos-server', 'pos-bar'] });
    const q = person('q', { availability: null });
    const plan = planWeek({ shifts: [srv, bar], candidates: [p, q], week: WEEK });
    expect(plan.unfilled).toEqual([]);
    expect(Object.fromEntries(plan.proposals.map((x) => [x.shiftId, x.userId]))).toEqual({ bar: 'p', srv: 'q' });
  });

  it('deterministic: the same people and shifts give the same plan, whatever the order of the input shifts', () => {
    const shifts = [shift('a', 0, 10, 14), shift('b', 0, 12, 18), shift('c', 1, 10, 14), shift('d', 2, 17, 23), shift('e', 2, 17, 23)];
    const candidates = [person('x'), person('y'), person('z', { availability: null })];
    const first = planWeek({ shifts, candidates, week: WEEK });
    const reversed = planWeek({ shifts: [...shifts].reverse(), candidates, week: WEEK });
    expect(reversed).toEqual(first);
    expect(planWeek({ shifts, candidates, week: WEEK })).toEqual(first);
  });

  it('does not change the candidates it is given', () => {
    const candidates = [person('a'), person('b')];
    planWeek({ shifts: [shift('x', 0, 10, 14), shift('y', 0, 12, 16)], candidates, week: WEEK });
    expect(candidates[0]!.shifts).toEqual([]);
    expect(candidates[1]!.shifts).toEqual([]);
  });

  it('gives each proposal the reasons rankStaff gave that person', () => {
    const plan = planWeek({ shifts: [shift('x', 0, 10, 14)], candidates: [person('a')], week: WEEK });
    expect(plan.proposals[0]!.reasons).toEqual([{ kind: 'available' }, { kind: 'hours_this_week', minutes: 0 }]);
  });
});
