// Pure availability math: rules → windows over a UTC range, merge, and subtraction of busy intervals.
// Ranges are half-open [start, end) in epoch milliseconds. No I/O.
import { MS_PER_DAY, MS_PER_MINUTE, localDayWall, wallClockToUtc, weekdayIndex } from '../hours/zone';

export type Rule =
  | { kind: 'WEEKLY'; weekday: number; startMinute: number; endMinute: number; timezone: string }
  | { kind: 'ONE_OFF'; startAt: Date; endAt: Date };

export interface Interval {
  start: number;
  end: number;
}

/** Sorted, with overlapping and touching intervals merged. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.start < i.end).sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) {
      last.end = Math.max(last.end, i.end);
    } else {
      out.push({ start: i.start, end: i.end });
    }
  }
  return out;
}

/** `base` minus `busy`. Both are interpreted as half-open ranges; busy intervals may overlap each other. */
export function subtractIntervals(base: readonly Interval[], busy: readonly Interval[]): Interval[] {
  let pieces: Interval[] = mergeIntervals(base);
  for (const b of mergeIntervals(busy)) {
    pieces = pieces.flatMap((p) => {
      if (b.end <= p.start || b.start >= p.end) return [p];
      const cut: Interval[] = [];
      if (b.start > p.start) cut.push({ start: p.start, end: b.start });
      if (b.end < p.end) cut.push({ start: b.end, end: p.end });
      return cut;
    });
  }
  return pieces;
}

function clip(start: number, end: number, from: number, to: number): Interval | undefined {
  const s = Math.max(start, from);
  const e = Math.min(end, to);
  return s < e ? { start: s, end: e } : undefined;
}

/** Windows one WEEKLY rule produces in [from, to), in the rule's own zone (DST-correct). */
function weeklyIntervals(rule: Extract<Rule, { kind: 'WEEKLY' }>, from: number, to: number): Interval[] {
  const out: Interval[] = [];
  // A window for local day D lies within [D 00:00 local, D+1 00:00 local]. Days from one before the range's
  // first local day to one after its last local day cover every window that can intersect [from, to).
  const first = localDayWall(new Date(from), rule.timezone) - MS_PER_DAY;
  const last = localDayWall(new Date(to), rule.timezone) + MS_PER_DAY;
  for (let day = first; day <= last; day += MS_PER_DAY) {
    if (weekdayIndex(day) !== rule.weekday) continue;
    const start = wallClockToUtc(day + rule.startMinute * MS_PER_MINUTE, rule.timezone).getTime();
    const end = wallClockToUtc(day + rule.endMinute * MS_PER_MINUTE, rule.timezone).getTime();
    const w = clip(start, end, from, to);
    if (w) out.push(w);
  }
  return out;
}

/**
 * The windows the rules give in [from, to): clipped to the range, merged and sorted. Occupancy is NOT applied
 * here; callers subtract it when they need free time only.
 */
export function expandRules(rules: readonly Rule[], range: { from: Date; to: Date }): Interval[] {
  const from = range.from.getTime();
  const to = range.to.getTime();
  const out: Interval[] = [];
  for (const rule of rules) {
    if (rule.kind === 'ONE_OFF') {
      const w = clip(rule.startAt.getTime(), rule.endAt.getTime(), from, to);
      if (w) out.push(w);
    } else {
      out.push(...weeklyIntervals(rule, from, to));
    }
  }
  return mergeIntervals(out);
}

export function toTimeRange(i: Interval): { startAt: string; endAt: string } {
  return { startAt: new Date(i.start).toISOString(), endAt: new Date(i.end).toISOString() };
}
