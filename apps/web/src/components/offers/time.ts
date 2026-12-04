// Posting time helpers (T610). Puerto Rico is UTC-4 all year (no DST), so the offset is a constant.
const PR_UTC_OFFSET_HOURS = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const RATE_RE = /^\d{1,5}(\.\d{1,2})?$/;

/** The Puerto Rico wall-clock date and time as a UTC instant in ms. Returns null for a malformed or impossible input. */
export function prWallClockToMs(date: string, time: string): number | null {
  const d = DATE_RE.exec(date);
  const t = TIME_RE.exec(time);
  if (!d || !t) return null;
  const [year, month, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return Date.UTC(year, month - 1, day, Number(t[1]) + PR_UTC_OFFSET_HOURS, Number(t[2]));
}

/**
 * Start and end of a shift from the Puerto Rico day and two HH:MM times, as UTC ISO strings.
 * An end at or before the start means the next day (22:00 to 02:00 crosses midnight). Null when an input is invalid.
 */
export function postingWindowIso(date: string, startTime: string, endTime: string): { startAt: string; endAt: string } | null {
  const start = prWallClockToMs(date, startTime);
  const end = prWallClockToMs(date, endTime);
  if (start === null || end === null) return null;
  const endMs = end <= start ? end + DAY_MS : end;
  return { startAt: new Date(start).toISOString(), endAt: new Date(endMs).toISOString() };
}

/** Dollars typed in a form ("15", "15.5", "15.50") as whole cents, or null when not a positive amount. */
export function dollarsToCents(input: string): number | null {
  const v = input.trim();
  if (!RATE_RE.test(v)) return null;
  const cents = Math.round(Number(v) * 100);
  return cents >= 1 ? cents : null;
}
