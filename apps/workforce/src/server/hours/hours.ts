// Scheduled minutes per staff per ISO week (Monday 00:00 local) in a time zone (T303). Pure: no Prisma, no I/O.
// Local calendar fields and zone offsets come from Intl; all arithmetic is on epoch milliseconds.

/** Workforce does not store a restaurant zone yet; Core's Restaurant.timezone defaults to this. */
export const DEFAULT_TIME_ZONE = 'America/Puerto_Rico';

export function restaurantTimeZone(_restaurantId: string): string {
  return DEFAULT_TIME_ZONE;
}

const MS_PER_MINUTE = 60_000;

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
 * The UTC instant of local midnight on the given calendar date (month 1-12). The offset is taken at the
 * candidate local time and re-checked once, so DST transitions on that day are handled.
 */
function localMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const wall = Date.UTC(year, month - 1, day);
  let utc = wall - offsetMs(new Date(wall), timeZone);
  utc = wall - offsetMs(new Date(utc), timeZone);
  return new Date(utc);
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** The ISO week (Monday 00:00 local) containing `instant` in `timeZone`. */
export function weekStartOf(instant: Date, timeZone: string): { weekStart: string; startsAt: Date } {
  const p = localParts(instant, timeZone);
  const dayOfWeek = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay(); // 0 = Sunday
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  const monday = new Date(Date.UTC(p.year, p.month - 1, p.day - daysSinceMonday));
  const year = monday.getUTCFullYear();
  const month = monday.getUTCMonth() + 1;
  const day = monday.getUTCDate();
  return {
    weekStart: `${year}-${pad2(month)}-${pad2(day)}`,
    startsAt: localMidnight(year, month, day, timeZone),
  };
}

/** Start of the ISO week after the one starting on the local date `weekStart` (YYYY-MM-DD). */
function nextWeekStartMs(weekStart: string, timeZone: string): number {
  const [y, m, d] = weekStart.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 7));
  return localMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timeZone).getTime();
}

function byStaffThenWeek(a: ScheduledMinutes, b: ScheduledMinutes): number {
  if (a.staffId !== b.staffId) return a.staffId < b.staffId ? -1 : 1;
  if (a.weekStart !== b.weekStart) return a.weekStart < b.weekStart ? -1 : 1;
  return 0;
}

export interface ScheduledMinutes {
  staffId: string;
  weekStart: string;
  scheduledMinutes: number;
}

/**
 * Minutes per (staff, ISO week in `timeZone`) for shifts clipped to [range.from, range.to). A shift is split
 * at local week boundaries. Minutes are elapsed real time: ms are summed per bucket and rounded once.
 * Buckets with zero minutes are omitted; output is sorted by staffId, then weekStart.
 */
export function scheduledMinutes(
  shifts: { staffId: string; startAt: Date; endAt: Date }[],
  range: { from: Date; to: Date },
  timeZone: string,
): ScheduledMinutes[] {
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();
  const buckets = new Map<string, { staffId: string; weekStart: string; ms: number }>();

  for (const shift of shifts) {
    const end = Math.min(shift.endAt.getTime(), toMs);
    let cursor = Math.max(shift.startAt.getTime(), fromMs);
    while (cursor < end) {
      const week = weekStartOf(new Date(cursor), timeZone);
      const nextWeek = nextWeekStartMs(week.weekStart, timeZone);
      if (nextWeek <= cursor) throw new Error('week boundary did not advance');
      const segmentEnd = Math.min(end, nextWeek);
      const key = `${shift.staffId}\u0000${week.weekStart}`;
      const bucket = buckets.get(key) ?? { staffId: shift.staffId, weekStart: week.weekStart, ms: 0 };
      bucket.ms += segmentEnd - cursor;
      buckets.set(key, bucket);
      cursor = segmentEnd;
    }
  }

  return [...buckets.values()]
    .map((b) => ({ staffId: b.staffId, weekStart: b.weekStart, scheduledMinutes: Math.round(b.ms / MS_PER_MINUTE) }))
    .filter((r) => r.scheduledMinutes > 0)
    .sort(byStaffThenWeek);
}
