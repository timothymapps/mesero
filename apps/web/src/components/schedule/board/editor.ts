// Pure logic of the shift editor (T1203): form values from a shift, suggested times for a new one, and the form back
// to an instant range in the restaurant zone. No React, no server imports.
import type { ShiftDto } from '@mesero/contracts';
import { addDays, localClock, localDayKey, zonedIso } from '../gaps/zone';

export interface EditorValues {
  /** Restaurant-local day 'YYYY-MM-DD'. */
  date: string;
  /** 'HH:mm' local. An end at or before the start means the next day. */
  start: string;
  end: string;
  positionId: string;
  /** null = "Sin asignar" (open shift). */
  resourceId: string | null;
}

export const DEFAULT_TIMES = { start: '16:00', end: '22:00' } as const;
const DAY_MS = 86_400_000;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function valuesFromShift(s: ShiftDto): EditorValues {
  return {
    date: localDayKey(s.startAt),
    start: localClock(s.startAt),
    end: localClock(s.endAt),
    positionId: s.positionId,
    resourceId: s.staffId,
  };
}

/**
 * Times for a new shift: the start/end pair this person works most often in the loaded shifts, else the most common
 * pair of the week, else 4–10 p. m. Cancelled shifts are ignored; ties go to the earliest pair.
 */
export function suggestTimes(shifts: readonly ShiftDto[], resourceId: string | null): { start: string; end: string } {
  const live = shifts.filter((s) => s.status !== 'CANCELLED');
  const mostCommon = (list: readonly ShiftDto[]) => {
    const counts = new Map<string, number>();
    for (const s of list) {
      const key = `${localClock(s.startAt)}-${localClock(s.endAt)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const best = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (!best) return null;
    const [start, end] = best[0].split('-') as [string, string];
    return { start, end };
  };
  return (
    (resourceId !== null ? mostCommon(live.filter((s) => s.staffId === resourceId)) : null) ??
    mostCommon(live) ?? { ...DEFAULT_TIMES }
  );
}

/** The form as ISO instants, or null when a field is malformed. End ≤ start rolls to the next day (overnight). */
export function rangeOf(v: Pick<EditorValues, 'date' | 'start' | 'end'>): { start: string; end: string } | null {
  if (!DATE.test(v.date) || !CLOCK.test(v.start) || !CLOCK.test(v.end)) return null;
  const start = zonedIso(v.date, v.start);
  const endDay = v.end <= v.start ? addDays(v.date, 1) : v.date;
  const end = zonedIso(endDay, v.end);
  const length = Date.parse(end) - Date.parse(start);
  if (!(length > 0) || length > DAY_MS) return null;
  return { start, end };
}
