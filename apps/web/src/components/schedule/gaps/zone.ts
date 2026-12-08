// Puerto Rico calendar helpers for the schedule views (T503). Pure: no Next or server imports, so they are unit-testable.
// Every day boundary goes through Intl with the restaurant zone. Dates are plain 'YYYY-MM-DD' keys.
import { plainSpaces } from 'components/gigs/format';

export const RESTAURANT_TZ = 'America/Puerto_Rico';

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MINUTE_MS = 60_000;

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function keyOf(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

function parseKey(key: string): { y: number; m: number; d: number } {
  const match = DATE_KEY.exec(key);
  if (!match) throw new Error(`not a date key: ${key}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** Wall-clock parts of an instant in the restaurant zone. */
function wallParts(instant: Date): { y: number; m: number; d: number; h: number; min: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: RESTAURANT_TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const part = (type: string) => Number(fmt.formatToParts(instant).find((p) => p.type === type)?.value);
  return { y: part('year'), m: part('month'), d: part('day'), h: part('hour'), min: part('minute') };
}

/** Zone offset from UTC in minutes at an instant (PR is UTC-4 all year). */
function offsetMinutes(instant: Date): number {
  const w = wallParts(instant);
  const wallAsUtc = Date.UTC(w.y, w.m - 1, w.d, w.h, w.min);
  const truncated = Math.floor(instant.getTime() / MINUTE_MS) * MINUTE_MS;
  return (wallAsUtc - truncated) / MINUTE_MS;
}

/** The restaurant-local calendar day of an instant, as 'YYYY-MM-DD'. */
export function localDayKey(iso: string | Date): string {
  const w = wallParts(typeof iso === 'string' ? new Date(iso) : iso);
  return keyOf(w.y, w.m, w.d);
}

/** Calendar arithmetic on a date key (no zone involved). */
export function addDays(key: string, days: number): string {
  const { y, m, d } = parseKey(key);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Monday of the week containing the date key (weeks start Monday). */
export function mondayOf(key: string): string {
  const { y, m, d } = parseKey(key);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(key, -((dow + 6) % 7));
}

/** The Monday of the current week in Puerto Rico time. */
export function currentWeekStart(now: Date = new Date()): string {
  return mondayOf(localDayKey(now));
}

/** Reads `?week=`. Anything missing or malformed is undefined; a non-Monday date snaps back to its Monday. */
export function parseWeekParam(value: string | undefined): string | undefined {
  if (!value || !DATE_KEY.test(value)) return undefined;
  const { y, m, d } = parseKey(value);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return undefined;
  return mondayOf(value);
}

/** UTC ISO instant of local midnight at the start of a restaurant-local day. */
export function zonedMidnightIso(key: string): string {
  const { y, m, d } = parseKey(key);
  const guess = Date.UTC(y, m - 1, d);
  // Two passes so an offset change between the guess and the answer is still resolved.
  const first = guess - offsetMinutes(new Date(guess)) * MINUTE_MS;
  const second = guess - offsetMinutes(new Date(first)) * MINUTE_MS;
  return new Date(second).toISOString();
}

export interface WeekBounds {
  /** Inclusive start (local Monday 00:00), UTC ISO. */
  from: string;
  /** Exclusive end (next Monday 00:00), UTC ISO. */
  to: string;
  /** The seven day keys, Monday first. */
  days: string[];
}

export function weekBounds(weekStart: string): WeekBounds {
  return {
    from: zonedMidnightIso(weekStart),
    to: zonedMidnightIso(addDays(weekStart, 7)),
    days: Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
  };
}

function noonUtc(key: string): Date {
  const { y, m, d } = parseKey(key);
  // Noon UTC is 08:00 in Puerto Rico, so the formatted day is the intended one.
  return new Date(Date.UTC(y, m - 1, d, 12));
}

/** "Sábado, 12 de diciembre": Spanish sentence case, only the first letter capitalized (T1818). */
export function formatDayLabel(key: string, locale = 'es-PR'): string {
  const label = new Intl.DateTimeFormat(locale, { timeZone: RESTAURANT_TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(
    noonUtc(key),
  );
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

export function formatLongDate(key: string, locale = 'es-PR'): string {
  return new Intl.DateTimeFormat(locale, { timeZone: RESTAURANT_TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(
    noonUtc(key),
  );
}

export function formatTime(iso: string, locale = 'es-PR'): string {
  return plainSpaces(new Intl.DateTimeFormat(locale, { timeZone: RESTAURANT_TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)));
}

/** Restaurant-local wall clock of an instant, 'HH:mm' (24 h, for <input type="time">). */
export function localClock(iso: string): string {
  const w = wallParts(new Date(iso));
  return `${pad(w.h)}:${pad(w.min)}`;
}

/** UTC ISO instant of restaurant-local `key` at `clock` ('HH:mm'). */
export function zonedIso(key: string, clock: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!match) throw new Error(`not a clock: ${clock}`);
  const { y, m, d } = parseKey(key);
  const guess = Date.UTC(y, m - 1, d, Number(match[1]), Number(match[2]));
  const first = guess - offsetMinutes(new Date(guess)) * MINUTE_MS;
  const second = guess - offsetMinutes(new Date(first)) * MINUTE_MS;
  return new Date(second).toISOString();
}

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

/** Compact week range for the toolbar: "7–13 dic 2026", "28 dic 2026 – 3 ene 2027", "30 nov – 6 dic 2026". */
export function formatWeekRange(weekStart: string): string {
  const a = parseKey(weekStart);
  const b = parseKey(addDays(weekStart, 6));
  const mon = (p: { m: number }) => SHORT_MONTHS[p.m - 1];
  if (a.y !== b.y) return `${a.d} ${mon(a)} ${a.y} – ${b.d} ${mon(b)} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${mon(a)} – ${b.d} ${mon(b)} ${b.y}`;
  return `${a.d}–${b.d} ${mon(b)} ${b.y}`;
}
