// Local-time math for Calendar (copied from Workforce's hours.ts, limited to what Calendar uses).
// Local calendar fields and zone offsets come from Intl; all arithmetic is on epoch milliseconds.
import { CalendarError } from '../errors';

/** Calendar rules and weekly hours default to Puerto Rico (no DST). */
export const DEFAULT_TIME_ZONE = 'America/Puerto_Rico';

export const MS_PER_MINUTE = 60_000;
export const MS_PER_DAY = 86_400_000;

/** True when the runtime knows the IANA zone name. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function localParts(instant: Date, timeZone: string): LocalParts {
  const parts = formatterFor(timeZone).formatToParts(instant);
  const num = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: num('year'),
    month: num('month'),
    day: num('day'),
    hour: num('hour'),
    minute: num('minute'),
    second: num('second'),
  };
}

/** Local wall-clock fields read as if they were UTC (ms). */
function wallClockMs(p: LocalParts): number {
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** The zone's UTC offset in ms at `instant` (local = UTC + offset), at whole-second precision. */
function offsetMs(instant: Date, timeZone: string): number {
  const wholeSecondMs = Math.floor(instant.getTime() / 1000) * 1000;
  return wallClockMs(localParts(instant, timeZone)) - wholeSecondMs;
}

/**
 * Converts a wall-clock time (given as if it were UTC, in ms) in `timeZone` to the UTC instant. The offset is
 * taken at the candidate instant and re-checked once, so a DST change inside the day is handled.
 */
export function wallClockToUtc(wallMs: number, timeZone: string): Date {
  const first = wallMs - offsetMs(new Date(wallMs), timeZone);
  return new Date(wallMs - offsetMs(new Date(first), timeZone));
}

/** Wall-clock ms of local midnight on the local calendar date of `instant` (the date, as if UTC). */
export function localDayWall(instant: Date, timeZone: string): number {
  const p = localParts(instant, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day);
}

/** The UTC instant of local midnight at the start of the local date `dayWall` (from `localDayWall`). */
export function localMidnight(dayWall: number, timeZone: string): Date {
  return wallClockToUtc(dayWall, timeZone);
}

/** 0 = Monday .. 6 = Sunday, for a `localDayWall` value. */
export function weekdayIndex(dayWall: number): number {
  return (new Date(dayWall).getUTCDay() + 6) % 7;
}

/**
 * Parses a YYYY-MM-DD calendar date into `localDayWall` form. Undefined unless it is a real date.
 */
export function parseCalendarDate(value: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const wall = Date.UTC(y, mo - 1, d);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return undefined;
  return wall;
}

/** YYYY-MM-DD for a `localDayWall` value. */
export function formatCalendarDate(dayWall: number): string {
  return new Date(dayWall).toISOString().slice(0, 10);
}

/**
 * The Monday of the week a `weekStart` (YYYY-MM-DD, must be a Monday) names, and the week's bounds as UTC
 * instants in `timeZone`: [from, to) is seven local days. 400 VALIDATION otherwise.
 */
export function mondayWeekBounds(weekStart: string | undefined, timeZone: string): { weekStart: string; from: Date; to: Date } {
  const wall = weekStart === undefined ? undefined : parseCalendarDate(weekStart);
  if (wall === undefined) {
    throw new CalendarError('VALIDATION', 'weekStart must be a YYYY-MM-DD date', { weekStart: 'must be YYYY-MM-DD' });
  }
  if (weekdayIndex(wall) !== 0) {
    throw new CalendarError('VALIDATION', 'weekStart must be a Monday', { weekStart: 'must be a Monday' });
  }
  return {
    weekStart: formatCalendarDate(wall),
    from: localMidnight(wall, timeZone),
    to: localMidnight(wall + 7 * MS_PER_DAY, timeZone),
  };
}
