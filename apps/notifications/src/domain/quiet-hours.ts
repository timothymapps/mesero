// Quiet hours (T700). A preference holds a window in minutes from local midnight; it may wrap past midnight
// (22:00 → 07:00). A non-urgent message created inside the window is held until the window ends.

/** Minutes since local midnight at `at` in `timeZone` (falls back to Puerto Rico for an unknown zone). */
export function localMinutes(at: Date, timeZone: string): number {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  } catch {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Puerto_Rico',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(at);
  }
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return (hour % 24) * 60 + minute;
}

export interface QuietWindow {
  quietStart: number | null;
  quietEnd: number | null;
  timezone: string;
}

/**
 * When a message created at `now` may be sent: `now` itself outside the window (or with no window), otherwise
 * the end of the window. Start == end means no window.
 */
export function sendAfter(now: Date, w: QuietWindow | null | undefined): Date {
  if (!w || w.quietStart === null || w.quietEnd === null || w.quietStart === w.quietEnd) return now;
  const m = localMinutes(now, w.timezone);
  const { quietStart: s, quietEnd: e } = w;
  const inside = s < e ? m >= s && m < e : m >= s || m < e;
  if (!inside) return now;
  const wait = (e - m + 1440) % 1440;
  // Whole minutes from the current local minute; drop the seconds so the hold ends on the minute.
  const startOfMinute = Math.floor(now.getTime() / 60_000) * 60_000;
  return new Date(startOfMinute + wait * 60_000);
}
