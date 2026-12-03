// Spanish text for the live region (T524). Times come from the restaurant zone, never the browser's.
import { TZDate } from '@date-fns/tz';
import { weekdayLabel } from '../Header';
import { AGENDA_STRINGS, ES_PR } from '../strings';
import { formatClock } from '../time';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** YYYY-MM-DD of an instant in the restaurant zone. */
function localDay(ms: number, tz: string): string {
  const t = new TZDate(ms, tz);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}

/** "vie 18:00–02:00": weekday of the start, then the clock range. */
export function whenText(start: string, end: string, tz: string): string {
  const from = Date.parse(start);
  const day = weekdayLabel(localDay(from, tz));
  return `${day} ${AGENDA_STRINGS.timeRange(formatClock(from, tz), formatClock(Date.parse(end), tz))}`;
}

/** "18:00–23:00": the clock range only. */
export function clockRangeText(start: string, end: string, tz: string): string {
  return AGENDA_STRINGS.timeRange(formatClock(Date.parse(start), tz), formatClock(Date.parse(end), tz));
}

export function rowNameText(resourceId: string | null, labels: ReadonlyMap<string, string>): string {
  if (resourceId === null) return ES_PR.openShifts;
  return labels.get(resourceId) ?? '';
}
