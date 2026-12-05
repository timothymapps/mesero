// Staff suggestions for one schedule slot (T1601, "Sugeridos" in the shift editor). Pure: no I/O, no clock.
//
// Unlike `rank` (gig workers × postings), this ranks a restaurant's own active staff for a shift on its board, using
// only what that restaurant may see: its own shifts, the availability each person shared with it, anonymous busy time
// elsewhere and approved days off. Nothing here names another restaurant or the hours worked there.
//
// Hard rules (the person is left out, with the first rule that fails, in this order):
//   1. position  the person has the slot's position: one of their positions on this board (by id) or on their worker
//                profile (by code). A person with no known position yet passes.
//   2. time_off  no approved day off overlaps the slot
//   3. busy      none of their other shifts here and no busy time elsewhere overlaps the slot (half-open ranges)
// Soft rules (scored in [0, 1], combined with STAFF_WEIGHTS, each explained by a reason):
//   availability  shared and covering the whole slot 1 ("available"); not shared 0.5 ("not_shared"); shared but not
//                 covering 0 ("outside_availability")
//   hours         fewest first: 1 − minutes already here this week / fullWeekMinutes (floor 0); 0 when the slot would
//                 take them over the weekly maximum on their profile ("over_weekly_max"). Always "hours_this_week".
//   preference    with a worker profile, the share of the preferences they set (day, time band, shift length) that the
//                 slot meets: all → "preferred_schedule", any missed → "outside_preferred_schedule"; none set 0.5
//   rest          rest since/until their nearest other shift here: ≥ restMinutes 1, less scales down linearly
//                 ("short_rest" with the minutes)
// Order: score desc, then input order (stable).
import { bandOf, covers, localDayHour } from './engine';
import type { Range, TimeBand } from './types';

/** The slot being filled: one shift on the board. */
export interface StaffSlot extends Range {
  positionId: string;
  positionCode: string;
  /** The board week [Monday 00:00, next Monday 00:00) in the restaurant zone, for the weekly hours. */
  week: Range;
}

/** Scheduling preferences from the person's worker profile (Marketplace). Empty or null = no preference. */
export interface StaffSchedulePrefs {
  /** 0=Mon..6=Sun in the restaurant zone. */
  preferredDays: readonly number[];
  preferredBands: readonly TimeBand[];
  maxHoursPerWeek: number | null;
  minShiftMinutes: number | null;
  maxShiftMinutes: number | null;
}

export interface StaffCandidate {
  id: string;
  /** Position ids of the person's shifts on this board. */
  positionIds: readonly string[];
  /** Position codes from the person's worker profile, if any. */
  positionCodes: readonly string[];
  /** Their other live shifts at this restaurant (not the one being edited). */
  shifts: readonly Range[];
  /** Approved days off. */
  timeOff: readonly Range[];
  /** Availability shared with this restaurant, or null when never shared (or not readable). */
  availability: readonly Range[] | null;
  /** Busy time elsewhere: no restaurant, no kind. */
  busy: readonly Range[];
  /** null without a worker profile. */
  prefs: StaffSchedulePrefs | null;
}

export type StaffHardKey = 'position' | 'time_off' | 'busy';

export type StaffReason =
  | { kind: 'available' }
  | { kind: 'not_shared' }
  | { kind: 'outside_availability' }
  | { kind: 'hours_this_week'; minutes: number }
  | { kind: 'over_weekly_max'; maxHours: number }
  | { kind: 'preferred_schedule' }
  | { kind: 'outside_preferred_schedule' }
  | { kind: 'short_rest'; minutes: number };

export interface RankedStaff<T extends StaffCandidate = StaffCandidate> {
  candidate: T;
  score: number;
  /** Minutes of their other shifts here that fall in the slot's week. */
  weekMinutes: number;
  /** In a fixed order: availability, hours, weekly max, preference, rest. */
  reasons: StaffReason[];
}

export interface StaffRanking<T extends StaffCandidate = StaffCandidate> {
  ranked: RankedStaff<T>[];
  excluded: { candidate: T; failed: StaffHardKey }[];
}

export interface StaffRankConfig {
  timezone: string;
  /** Rest between two shifts that counts as enough. */
  restMinutes: number;
  /** Weekly minutes at which the hours score reaches 0. */
  fullWeekMinutes: number;
  weights: { availability: number; hours: number; preference: number; rest: number };
}

/** Weights sum to 1: availability first, then fair hours, then the person's own preferences, then rest. */
export const STAFF_WEIGHTS = Object.freeze({ availability: 0.4, hours: 0.25, preference: 0.2, rest: 0.15 });

export const DEFAULT_STAFF_CONFIG: StaffRankConfig = Object.freeze({
  timezone: 'America/Puerto_Rico',
  restMinutes: 8 * 60,
  fullWeekMinutes: 40 * 60,
  weights: STAFF_WEIGHTS,
}) as StaffRankConfig;

const MINUTE = 60_000;
const t = (iso: string) => {
  const v = Date.parse(iso);
  if (Number.isNaN(v)) throw new RangeError(`invalid timestamp: ${iso}`);
  return v;
};
const overlaps = (a: Range, b: Range) => t(a.startAt) < t(b.endAt) && t(b.startAt) < t(a.endAt);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** The first hard rule the person fails for the slot, or null. */
export function staffHardCheck(slot: StaffSlot, c: StaffCandidate): StaffHardKey | null {
  const known = c.positionIds.length > 0 || c.positionCodes.length > 0;
  if (known && !c.positionIds.includes(slot.positionId) && !c.positionCodes.includes(slot.positionCode)) return 'position';
  if (c.timeOff.some((r) => overlaps(r, slot))) return 'time_off';
  if (c.shifts.some((r) => overlaps(r, slot)) || c.busy.some((r) => overlaps(r, slot))) return 'busy';
  return null;
}

/** Minutes of `ranges` inside `week` (each range clipped to it). */
function minutesIn(ranges: readonly Range[], week: Range): number {
  const from = t(week.startAt);
  const to = t(week.endAt);
  let total = 0;
  for (const r of ranges) total += Math.max(0, Math.min(t(r.endAt), to) - Math.max(t(r.startAt), from));
  return Math.round(total / MINUTE);
}

/** Minutes between the slot and the nearest of `shifts` (which do not overlap it), or null with none. */
function nearestRest(slot: Range, shifts: readonly Range[]): number | null {
  let best: number | null = null;
  for (const r of shifts) {
    const gap = Math.max(t(slot.startAt) - t(r.endAt), t(r.startAt) - t(slot.endAt)) / MINUTE;
    if (best === null || gap < best) best = gap;
  }
  return best;
}

/** Score and reasons of one person who passed the hard rules. */
export function staffScore(slot: StaffSlot, c: StaffCandidate, config: StaffRankConfig = DEFAULT_STAFF_CONFIG): Omit<RankedStaff, 'candidate'> {
  const reasons: StaffReason[] = [];
  const slotMinutes = (t(slot.endAt) - t(slot.startAt)) / MINUTE;

  let availability: number;
  if (c.availability === null) {
    availability = 0.5;
    reasons.push({ kind: 'not_shared' });
  } else if (covers(c.availability, slot)) {
    availability = 1;
    reasons.push({ kind: 'available' });
  } else {
    availability = 0;
    reasons.push({ kind: 'outside_availability' });
  }

  const weekMinutes = minutesIn(c.shifts, slot.week);
  reasons.push({ kind: 'hours_this_week', minutes: weekMinutes });
  let hours = clamp01(1 - weekMinutes / config.fullWeekMinutes);
  const max = c.prefs?.maxHoursPerWeek ?? null;
  if (max !== null && weekMinutes + slotMinutes > max * 60) {
    hours = 0;
    reasons.push({ kind: 'over_weekly_max', maxHours: max });
  }

  let preference = 0.5;
  if (c.prefs) {
    const p = c.prefs;
    const checks: boolean[] = [];
    const { weekday, hour } = localDayHour(slot.startAt, config.timezone);
    if (p.preferredDays.length > 0) checks.push(p.preferredDays.includes(weekday));
    if (p.preferredBands.length > 0) checks.push(p.preferredBands.includes(bandOf(hour)));
    if (p.minShiftMinutes !== null || p.maxShiftMinutes !== null) {
      checks.push((p.minShiftMinutes === null || slotMinutes >= p.minShiftMinutes) && (p.maxShiftMinutes === null || slotMinutes <= p.maxShiftMinutes));
    }
    if (checks.length > 0) {
      preference = checks.filter(Boolean).length / checks.length;
      reasons.push({ kind: preference === 1 ? 'preferred_schedule' : 'outside_preferred_schedule' });
    }
  }

  let rest = 1;
  const gap = nearestRest(slot, c.shifts);
  if (gap !== null && gap < config.restMinutes) {
    rest = clamp01(gap / config.restMinutes);
    reasons.push({ kind: 'short_rest', minutes: Math.round(gap) });
  }

  const w = config.weights;
  const score = w.availability * availability + w.hours * hours + w.preference * preference + w.rest * rest;
  return { score: round6(clamp01(score)), weekMinutes, reasons };
}

/**
 * Ranks staff for the slot: people failing a hard rule go to `excluded` (input order, with the rule), the rest are
 * scored and ordered by score desc, ties in input order. Same input → same output.
 */
export function rankStaff<T extends StaffCandidate>(
  slot: StaffSlot,
  candidates: readonly T[],
  config: StaffRankConfig = DEFAULT_STAFF_CONFIG,
): StaffRanking<T> {
  const scored: (RankedStaff<T> & { index: number })[] = [];
  const excluded: StaffRanking<T>['excluded'] = [];
  candidates.forEach((candidate, index) => {
    const failed = staffHardCheck(slot, candidate);
    if (failed) excluded.push({ candidate, failed });
    else scored.push({ candidate, index, ...staffScore(slot, candidate, config) });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return { ranked: scored.map(({ index: _index, ...r }) => r), excluded };
}
