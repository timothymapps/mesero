// Pure board logic (T501): row groups from the loaded week, default position for a new shift, header totals,
// and the local shift list update. No React, no server imports.
import { POSITION_LABELS, type PositionCode, type ShiftDto } from '@mesero/contracts';
import { formatHours } from '../hours/format';
import { localDayKey } from '../gaps/zone';

export type BoardShift = Pick<ShiftDto, 'id' | 'staffId' | 'positionId' | 'positionCode' | 'status' | 'startAt' | 'endAt'>;

/** The position code a person works most often in these shifts (cancelled shifts ignored), ties broken alphabetically by label. */
function dominantCode(shifts: readonly BoardShift[], staffId: string): PositionCode | null {
  const counts = new Map<PositionCode, number>();
  for (const s of shifts) {
    if (s.staffId !== staffId || s.status === 'CANCELLED') continue;
    counts.set(s.positionCode, (counts.get(s.positionCode) ?? 0) + 1);
  }
  let best: PositionCode | null = null;
  for (const [code, n] of counts) {
    if (best === null) {
      best = code;
      continue;
    }
    const bestN = counts.get(best) ?? 0;
    if (n > bestN || (n === bestN && POSITION_LABELS[code].localeCompare(POSITION_LABELS[best], 'es') < 0)) best = code;
  }
  return best;
}

/**
 * Row group per staff member: the label of the position they work most often in the loaded week
 * (ties → alphabetical by label). People with no shifts get `noPositionLabel`.
 */
export function deriveGroups(
  shifts: readonly BoardShift[],
  staffIds: readonly string[],
  noPositionLabel: string,
): Map<string, string> {
  const groups = new Map<string, string>();
  for (const staffId of staffIds) {
    const code = dominantCode(shifts, staffId);
    groups.set(staffId, code === null ? noPositionLabel : POSITION_LABELS[code]);
  }
  return groups;
}

/** Default position for a new shift for this person: the position of their dominant code, or null if none. */
export function defaultPositionId(shifts: readonly BoardShift[], staffId: string): string | null {
  const code = dominantCode(shifts, staffId);
  if (code === null) return null;
  const match = shifts.find((s) => s.staffId === staffId && s.positionCode === code && s.status !== 'CANCELLED');
  return match ? match.positionId : null;
}

function minutesOf(s: Pick<BoardShift, 'startAt' | 'endAt'>): number {
  return (Date.parse(s.endAt) - Date.parse(s.startAt)) / 60_000;
}

/** Scheduled hours per restaurant-local day ('YYYY-MM-DD'), for every day given. Open shifts count. */
export function dayTotals(shifts: readonly BoardShift[], days: readonly string[]): Record<string, string> {
  const minutes = new Map<string, number>(days.map((d) => [d, 0]));
  for (const s of shifts) {
    if (s.status === 'CANCELLED') continue;
    const day = localDayKey(s.startAt);
    if (minutes.has(day)) minutes.set(day, (minutes.get(day) ?? 0) + minutesOf(s));
  }
  return Object.fromEntries([...minutes].map(([day, m]) => [day, formatHours(m)]));
}

/** Scheduled hours per staff member (cancelled shifts ignored). */
export function resourceTotals(shifts: readonly BoardShift[]): Record<string, string> {
  const minutes = new Map<string, number>();
  for (const s of shifts) {
    if (s.staffId === null || s.status === 'CANCELLED') continue;
    minutes.set(s.staffId, (minutes.get(s.staffId) ?? 0) + minutesOf(s));
  }
  return Object.fromEntries([...minutes].map(([staffId, m]) => [staffId, formatHours(m)]));
}

/** A gig worker's row on the board (T1300): the BOOKING staff id and the public card name ("Sofía T."). */
export interface GigWorker {
  id: string;
  label: string;
}

/**
 * Gig workers with a shift this week (T1300). An accepted gig puts the shift on the worker's BOOKING staff_ref,
 * which Workforce never lists as staff, so any assigned shift whose staffId is not in `staff` belongs to one. The
 * name is the shift's staffName (the public card name Marketplace sent when booking); `unknownName` if missing.
 * Only shifts that start on one of `days` (restaurant-local) count, like the grid's cells. Sorted by name.
 */
export function gigWorkers(
  shifts: readonly Pick<ShiftDto, 'staffId' | 'staffName' | 'startAt'>[],
  staffIds: readonly string[],
  days: readonly string[],
  unknownName: string,
): GigWorker[] {
  const roster = new Set(staffIds);
  const week = new Set(days);
  const names = new Map<string, string>();
  for (const s of shifts) {
    if (s.staffId === null || roster.has(s.staffId) || !week.has(localDayKey(s.startAt))) continue;
    if (!names.has(s.staffId) || (s.staffName && names.get(s.staffId) === unknownName)) {
      names.set(s.staffId, s.staffName || unknownName);
    }
  }
  return [...names]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Replaces the shift with the same id, or appends it. Returns a new array. */
export function upsertShift(list: readonly ShiftDto[], dto: ShiftDto): ShiftDto[] {
  const index = list.findIndex((s) => s.id === dto.id);
  if (index === -1) return [...list, dto];
  return list.map((s, i) => (i === index ? dto : s));
}
