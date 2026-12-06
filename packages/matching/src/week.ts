// Suggested week (T1602, "Sugerir semana"): proposes a person for every unassigned shift of one week. Pure: no I/O,
// no clock. Built on `rankStaff` (T1601), so the same hard rules and soft reasons apply.
//
// Greedy, hardest shift first:
//   1. Order the shifts by how few people are eligible (the hard rules of rankStaff, plus the weekly maximum), then by
//      start time, then by id. The shift with one possible person is placed before the ones everybody can take.
//   2. For each shift, take the top-ranked eligible person. Then, before the next shift, add the shift to that person's
//      state: its minutes count toward their week (so the hours score spreads the work fairly) and its time is busy
//      (so the proposal never overlaps itself).
//   3. The weekly maximum is a hard rule for the proposal: a person whose hours with this shift would pass their
//      maximum (`prefs.maxHoursPerWeek`) is skipped, even though rankStaff only scores it.
//   4. A shift nobody eligible can take goes to `unfilled`.
// Output: proposals and unfilled, both sorted by start time then id, so the same input always gives the same output.
// The input candidates are not mutated.
import { DEFAULT_STAFF_CONFIG, rankStaff, type RankedStaff, type StaffCandidate, type StaffRankConfig, type StaffReason, type StaffSlot } from './staff';
import type { Range } from './types';

const MINUTE = 60_000;

/** An unassigned shift of the week to fill. */
export interface WeekShift extends Range {
  id: string;
  positionId: string;
  positionCode: string;
}

export interface WeekPlanInput<T extends StaffCandidate = StaffCandidate> {
  /** The week's unassigned shifts. */
  shifts: readonly WeekShift[];
  /** The same staff data rankStaff takes: one entry per active person. */
  candidates: readonly T[];
  /** The board week [Monday 00:00, next Monday 00:00) in the restaurant zone. */
  week: Range;
  config?: StaffRankConfig;
}

export interface WeekProposal {
  shiftId: string;
  userId: string;
  /** rankStaff's reasons for this person at the moment they were proposed (hours before this shift). */
  reasons: StaffReason[];
}

export interface WeekPlan {
  proposals: WeekProposal[];
  unfilled: string[];
}

const instant = (iso: string) => Date.parse(iso);
const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byStartThenId = (a: WeekShift, b: WeekShift) => instant(a.startAt) - instant(b.startAt) || compareIds(a.id, b.id);

/** True when the person's hours with this slot would pass their weekly maximum (hard, not scored). */
function overWeeklyMax<T extends StaffCandidate>(ranked: RankedStaff<T>, slot: StaffSlot): boolean {
  const max = ranked.candidate.prefs?.maxHoursPerWeek ?? null;
  if (max === null) return false;
  const slotMinutes = (instant(slot.endAt) - instant(slot.startAt)) / MINUTE;
  return ranked.weekMinutes + slotMinutes > max * 60;
}

/** The people who may take the slot now, best first. */
function eligible<T extends StaffCandidate>(slot: StaffSlot, pool: readonly T[], config: StaffRankConfig): RankedStaff<T>[] {
  return rankStaff(slot, pool, config).ranked.filter((r) => !overWeeklyMax(r, slot));
}

export function planWeek<T extends StaffCandidate>(input: WeekPlanInput<T>): WeekPlan {
  const config = input.config ?? DEFAULT_STAFF_CONFIG;
  const slotOf = (s: WeekShift): StaffSlot => ({
    positionId: s.positionId,
    positionCode: s.positionCode,
    startAt: s.startAt,
    endAt: s.endAt,
    week: input.week,
  });

  // 1. Hardest first: fewest eligible people on the starting pool, then start time, then id.
  const difficulty = new Map(input.shifts.map((s) => [s.id, eligible(slotOf(s), input.candidates, config).length] as const));
  const order = [...input.shifts].sort((a, b) => difficulty.get(a.id)! - difficulty.get(b.id)! || byStartThenId(a, b));

  // 2–4. Greedy placement, updating the pool after each proposal.
  const pool: T[] = [...input.candidates];
  const proposals: WeekProposal[] = [];
  const unfilled: string[] = [];
  for (const shift of order) {
    const best = eligible(slotOf(shift), pool, config)[0];
    if (!best) {
      unfilled.push(shift.id);
      continue;
    }
    proposals.push({ shiftId: shift.id, userId: best.candidate.id, reasons: best.reasons });
    const index = pool.indexOf(best.candidate);
    pool[index] = { ...best.candidate, shifts: [...best.candidate.shifts, { startAt: shift.startAt, endAt: shift.endAt }] };
  }

  const byId = new Map(input.shifts.map((s) => [s.id, s] as const));
  proposals.sort((a, b) => byStartThenId(byId.get(a.shiftId)!, byId.get(b.shiftId)!));
  unfilled.sort((a, b) => byStartThenId(byId.get(a)!, byId.get(b)!));
  return { proposals, unfilled };
}
