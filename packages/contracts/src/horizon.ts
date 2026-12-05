// Scheduling horizon (T1503). A shift or a gig posting may start at most SCHEDULE_HORIZON_MONTHS calendar months
// after today, in Puerto Rico time, and no later than the end of that day. Workforce (shifts), Marketplace (postings)
// and the web schedule all use these functions so the server and the UI agree. Pure: no server or React imports.
// Puerto Rico is UTC-4 all year; the zone is still read through Intl, as Calendar and Workforce do.

export const SCHEDULE_TIME_ZONE = 'America/Puerto_Rico';
export const SCHEDULE_HORIZON_MONTHS = 3;
/** Refusal text for a start past the horizon (API problem detail; the web copy is the same sentence). */
export const BEYOND_HORIZON_MESSAGE = 'Solo puedes programar hasta 3 meses por adelantado.';

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const SECOND_MS = 1000;

const wallFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: SCHEDULE_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

interface WallParts {
  y: number;
  m: number;
  d: number;
  h: number;
  min: number;
  s: number;
}

function wallParts(instant: Date): WallParts {
  const parts = wallFormat.formatToParts(instant);
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: num('year'), m: num('month'), d: num('day'), h: num('hour'), min: num('minute'), s: num('second') };
}

function keyOf(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseKey(dayKey: string): { y: number; m: number; d: number } {
  const match = DAY_KEY.exec(dayKey);
  if (!match) throw new Error(`not a YYYY-MM-DD day key: ${dayKey}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** The Puerto Rico calendar day of an instant, 'YYYY-MM-DD'. */
export function localDateKey(instant: Date): string {
  const w = wallParts(instant);
  return keyOf(w.y, w.m, w.d);
}

/** Day key `days` after `dayKey` (calendar arithmetic, no zone). */
function addDaysKey(dayKey: string, days: number): string {
  const { y, m, d } = parseKey(dayKey);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/**
 * The day key `months` calendar months after `dayKey`. A day past the end of the target month is clamped to its last
 * day (30 Nov + 3 months = 28 or 29 Feb).
 */
export function addCalendarMonths(dayKey: string, months: number): string {
  const { y, m, d } = parseKey(dayKey);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return keyOf(first.getUTCFullYear(), first.getUTCMonth() + 1, Math.min(d, lastDay));
}

/** The last day a start may fall on, given Puerto Rico's day `dayKey` (today). */
export function horizonDateFromDay(dayKey: string): string {
  return addCalendarMonths(dayKey, SCHEDULE_HORIZON_MONTHS);
}

/** Zone offset in ms at an instant (local = UTC + offset), at whole-second precision. */
function offsetMs(instant: Date): number {
  const w = wallParts(instant);
  const wallAsUtc = Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s);
  return wallAsUtc - Math.floor(instant.getTime() / SECOND_MS) * SECOND_MS;
}

/** The UTC instant of local midnight at the start of the Puerto Rico day `dayKey`. */
function zoneMidnight(dayKey: string): Date {
  const { y, m, d } = parseKey(dayKey);
  const guess = Date.UTC(y, m - 1, d);
  // Two passes so an offset change between the guess and the answer is still resolved.
  const first = guess - offsetMs(new Date(guess));
  return new Date(guess - offsetMs(new Date(first)));
}

/** Last instant a start may have: the final millisecond of the horizon day, in Puerto Rico time. */
export function scheduleHorizonEnd(now: Date): Date {
  const dayAfter = addDaysKey(horizonDateFromDay(localDateKey(now)), 1);
  return new Date(zoneMidnight(dayAfter).getTime() - 1);
}

/** True when a shift or posting starting at `start` is past the scheduling horizon as of `now`. */
export function isBeyondHorizon(start: Date | string, now: Date = new Date()): boolean {
  const at = typeof start === 'string' ? new Date(start) : start;
  return at.getTime() > scheduleHorizonEnd(now).getTime();
}
