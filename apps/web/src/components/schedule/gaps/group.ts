// Open-shift grouping for the gaps view (T503). Pure. A shift belongs to the restaurant-local day it starts on,
// so an overnight 22:00–02:00 gap groups under its start day.
import { POSITION_LABELS, type ShiftDto } from '@mesero/contracts';
import { localDayKey, weekBounds } from './zone';

export type GapShift = Pick<ShiftDto, 'id' | 'startAt' | 'endAt' | 'staffId' | 'status' | 'positionId' | 'positionCode'>;

export interface GapItem {
  id: string;
  startAt: string;
  endAt: string;
  positionCode: string;
  /** Position name from the restaurant's positions, or the Spanish label for its code. */
  positionName: string;
}

export interface GapDay {
  /** Restaurant-local day key, 'YYYY-MM-DD'. */
  date: string;
  items: GapItem[];
}

/** The shared position label for a code (contracts' POSITION_LABELS is the one set of names, T1504). */
const codeLabel = (code: string): string => (POSITION_LABELS as Record<string, string>)[code] ?? code;

/**
 * Open shifts (no staff, not cancelled) that start on a day of the given week, grouped by local day.
 * Days without gaps are omitted. `positionNames` maps positionId to the restaurant's position name.
 */
export function groupOpenShifts(
  shifts: readonly GapShift[],
  weekStart: string,
  positionNames: Readonly<Record<string, string>> = {},
): GapDay[] {
  const byDay = new Map<string, GapItem[]>(weekBounds(weekStart).days.map((day) => [day, []]));

  for (const shift of shifts) {
    if (shift.staffId !== null && shift.staffId !== undefined) continue;
    if (shift.status === 'CANCELLED') continue;
    const bucket = byDay.get(localDayKey(shift.startAt));
    if (!bucket) continue; // Starts outside this week (an overlap from the query window).
    bucket.push({
      id: shift.id,
      startAt: shift.startAt,
      endAt: shift.endAt,
      positionCode: shift.positionCode,
      positionName: positionNames[shift.positionId] ?? codeLabel(shift.positionCode),
    });
  }

  return [...byDay.entries()]
    .filter(([, items]) => items.length > 0)
    .map(([date, items]) => ({
      date,
      items: items.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)),
    }));
}
