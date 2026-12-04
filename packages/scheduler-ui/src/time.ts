// Time math for the scheduler (T520 spike; T521 extends). Every computation uses the restaurant zone through
// @date-fns/tz, never the browser's zone. Components only see plain numbers (ms instants, fractions).
import { TZDate } from '@date-fns/tz';

export const MINUTE_MS = 60_000;

export interface ViewDay {
  /** Local calendar date YYYY-MM-DD in the restaurant zone. */
  date: string;
  /** Visible window of that day: [dayStartHour, dayEndHour) local, as UTC ms. */
  start: number;
  end: number;
}

export interface Segment {
  dayIndex: number;
  /** Position inside the day window, 0..1. */
  startFrac: number;
  endFrac: number;
  /** True when the shift continues before / after this segment. */
  clippedStart: boolean;
  clippedEnd: boolean;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(date: string): [number, number, number] {
  const m = DATE_RE.exec(date);
  if (!m) throw new RangeError(`invalid date ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Calendar arithmetic on a date-only value (zone-free by construction). */
export function addDays(date: string, days: number): string {
  const [y, mo, d] = parseDate(date);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

/** Monday of the ISO week containing `date`. */
export function mondayOf(date: string): string {
  const [y, mo, d] = parseDate(date);
  const weekday = (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() + 6) % 7; // 0 = Monday
  return addDays(date, -weekday);
}

/** UTC ms of local `date` + `hour` (hour may exceed 23: 26 = 02:00 next day) in `tz`. */
export function localInstant(date: string, hour: number, tz: string): number {
  const [y, mo, d] = parseDate(date);
  const dayOffset = Math.floor(hour / 24);
  return new TZDate(y, mo - 1, d + dayOffset, hour - dayOffset * 24, 0, 0, tz).getTime();
}

export function viewDays(view: 'day' | 'week', date: string, tz: string, dayStartHour = 6, dayEndHour = 26): ViewDay[] {
  if (!(dayEndHour > dayStartHour) || dayEndHour - dayStartHour > 24) throw new RangeError('invalid day window');
  const first = view === 'week' ? mondayOf(date) : date;
  const count = view === 'week' ? 7 : 1;
  return Array.from({ length: count }, (_, i) => {
    const d = addDays(first, i);
    return { date: d, start: localInstant(d, dayStartHour, tz), end: localInstant(d, dayEndHour, tz) };
  });
}

/** The visible pieces of [start, end) in each day window (overnight shifts may split). */
export function segmentsOf(startIso: string, endIso: string, days: readonly ViewDay[]): Segment[] {
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  const out: Segment[] = [];
  days.forEach((day, dayIndex) => {
    const a = Math.max(s, day.start);
    const b = Math.min(e, day.end);
    if (b <= a) return;
    const span = day.end - day.start;
    out.push({
      dayIndex,
      startFrac: (a - day.start) / span,
      endFrac: (b - day.start) / span,
      clippedStart: a > s,
      clippedEnd: b < e,
    });
  });
  return out;
}

/** Rounds minutes to the nearest multiple of `snap`. */
export function snapMinutes(minutes: number, snap: number): number {
  return Math.round(minutes / snap) * snap;
}

/** "HH:mm" in the restaurant zone. */
export function formatClock(ms: number, tz: string): string {
  const t = new TZDate(ms, tz);
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

/**
 * Sub-lanes for one person's blocks that overlap on screen (e.g. a draft over a published shift):
 * greedy interval colouring by start. Returns lane per id and the lane count.
 */
export function assignLanes(items: readonly { id: string; start: number; end: number }[]): {
  lanes: Map<string, number>;
  count: number;
} {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const laneEnds: number[] = [];
  const lanes = new Map<string, number>();
  for (const it of sorted) {
    let lane = laneEnds.findIndex((end) => end <= it.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(it.end);
    } else laneEnds[lane] = it.end;
    lanes.set(it.id, lane);
  }
  return { lanes, count: Math.max(1, laneEnds.length) };
}

/** UTC ms span from the start of the first day window to the end of the last one. */
export function viewRange(
  view: 'day' | 'week',
  date: string,
  tz: string,
  dayStartHour = 6,
  dayEndHour = 26,
): { start: number; end: number } {
  const days = viewDays(view, date, tz, dayStartHour, dayEndHour);
  return { start: days[0]!.start, end: days[days.length - 1]!.end };
}

/**
 * Locates an instant inside the day windows: minutes from the start of the window containing it.
 * A window's end is inclusive so that a shift ending exactly at the window edge (02:00) still lands in its day.
 * Windows are checked in order, so the first match wins. Returns null when outside every window.
 */
export function locate(iso: string, days: readonly ViewDay[]): { dayIndex: number; minutes: number } | null {
  const t = Date.parse(iso);
  for (let dayIndex = 0; dayIndex < days.length; dayIndex++) {
    const day = days[dayIndex]!;
    if (t >= day.start && t <= day.end) return { dayIndex, minutes: (t - day.start) / MINUTE_MS };
  }
  return null;
}

/** Inverse of `locate`: ISO UTC instant for `minutes` after the start of window `dayIndex`. */
export function instantAt(days: readonly ViewDay[], dayIndex: number, minutes: number): string {
  const day = days[dayIndex];
  if (!day) throw new RangeError(`no day window at index ${dayIndex}`);
  return new Date(day.start + minutes * MINUTE_MS).toISOString();
}

/**
 * Snaps an instant to the nearest `snap`-minute mark, measured from its day window start.
 * Outside every window it snaps on the UTC epoch minute grid instead.
 */
export function snapIso(iso: string, days: readonly ViewDay[], snap: 15 | 30): string {
  const located = locate(iso, days);
  if (located) return instantAt(days, located.dayIndex, snapMinutes(located.minutes, snap));
  const step = snap * MINUTE_MS;
  return new Date(Math.round(Date.parse(iso) / step) * step).toISOString();
}

/** Length of [startIso, endIso) in minutes (may be fractional for sub-minute input). */
export function durationMinutes(startIso: string, endIso: string): number {
  return (Date.parse(endIso) - Date.parse(startIso)) / MINUTE_MS;
}

/** Local calendar date YYYY-MM-DD of an instant in the restaurant zone. */
export function localDateOf(iso: string, tz: string): string {
  const t = new TZDate(Date.parse(iso), tz);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/** No-break space: keeps "9 p. m." on one line. */
const NBSP = String.fromCharCode(160);

function shortClock(ms: number, tz: string): { text: string; meridiem: string } {
  const t = new TZDate(ms, tz);
  const h = t.getHours();
  const m = t.getMinutes();
  const h12 = h % 12 || 12;
  return {
    text: m ? `${h12}:${String(m).padStart(2, '0')}` : String(h12),
    meridiem: h < 12 ? `a.${NBSP}m.` : `p.${NBSP}m.`,
  };
}

/**
 * es-PR short time range in the restaurant zone (style guide, Calendar): "4–9 p. m.", "4:30–9 p. m.",
 * "11 a. m.–4 p. m.", "10 p. m.–2 a. m.". The meridiem is written once when both ends share it.
 */
export function formatShortRange(startIso: string, endIso: string, tz: string): string {
  const a = shortClock(Date.parse(startIso), tz);
  const b = shortClock(Date.parse(endIso), tz);
  return a.meridiem === b.meridiem
    ? `${a.text}–${b.text}${NBSP}${b.meridiem}`
    : `${a.text}${NBSP}${a.meridiem}–${b.text}${NBSP}${b.meridiem}`;
}
