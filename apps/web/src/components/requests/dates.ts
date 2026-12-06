// Time off dates (T1505). The staff member picks whole days in Puerto Rico; Workforce stores [startAt, endAt) instants:
// from 00:00 of the first day to 00:00 after the last day (UTC−4 all year, no DST).
import { formatDay } from 'components/gigs/format';
import { prWallClockToMs } from 'components/offers/time';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest single request, in days (a longer absence is a conversation, not a form). */
export const MAX_TIME_OFF_DAYS = 60;

/** [startAt, endAt) for the days `from`..`to` (inclusive), or null when a date is invalid, reversed or too long. */
export function timeOffWindow(from: string, to: string): { startAt: string; endAt: string } | null {
  const start = prWallClockToMs(from, '00:00');
  const lastDay = prWallClockToMs(to, '00:00');
  if (start === null || lastDay === null || lastDay < start) return null;
  const end = lastDay + DAY_MS;
  if ((end - start) / DAY_MS > MAX_TIME_OFF_DAYS) return null;
  return { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() };
}

/** "viernes, 5 de marzo" or "viernes, 5 de marzo – domingo, 7 de marzo" for a stored request. */
export function formatTimeOffDays(startAt: string, endAt: string): string {
  const first = formatDay(startAt);
  const last = formatDay(new Date(Date.parse(endAt) - 1).toISOString());
  return first === last ? first : `${first} – ${last}`;
}
