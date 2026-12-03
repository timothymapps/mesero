// Visual order of rows and shift pieces (T524). Keyboard moves (Up/Down, Home/End, roving focus) follow this order,
// which mirrors what Scheduler renders: "Turnos abiertos" first, then people grouped by `group` (first-seen order).
import type { SchedulerResource, SchedulerShift } from '../types';
import { ES_PR } from '../strings';
import { segmentsOf, type ViewDay } from '../time';

/** Row id of the "Turnos abiertos" row (open shifts have resourceId null). */
export const OPEN_ROW = '__open__';

/** Resources grouped by `group`, groups in first-seen order; ungrouped people go to "Sin puesto". */
export function groupResources(resources: readonly SchedulerResource[]): [string, SchedulerResource[]][] {
  const g = new Map<string, SchedulerResource[]>();
  for (const r of resources) {
    const key = r.group ?? ES_PR.noGroup;
    const list = g.get(key);
    if (list) list.push(r);
    else g.set(key, [r]);
  }
  return [...g.entries()];
}

/** Row ids top to bottom: the open row, then every person in grouped order. */
export function rowOrder(resources: readonly SchedulerResource[]): string[] {
  return [OPEN_ROW, ...groupResources(resources).flatMap(([, list]) => list.map((r) => r.id))];
}

/** Row id a shift is drawn in. */
export function rowIdOf(shift: Pick<SchedulerShift, 'resourceId'>): string {
  return shift.resourceId ?? OPEN_ROW;
}

/** Id of one drawn piece of a shift (a shift crossing a day window is drawn once per day). */
export function pieceKey(id: string, dayIndex: number): string {
  return `${id}:${dayIndex}`;
}

export interface OrderedPiece {
  key: string;
  id: string;
  rowId: string;
}

/**
 * Every drawn piece in visual order: rows top to bottom; inside a row by start time, then by day. Shifts whose
 * resource is not in `resources` are not drawn, so they are left out here too.
 */
export function visualOrder(
  shifts: readonly SchedulerShift[],
  resources: readonly SchedulerResource[],
  days: readonly ViewDay[],
): OrderedPiece[] {
  const rows = rowOrder(resources);
  const known = new Set(rows);
  const byRow = new Map<string, SchedulerShift[]>();
  for (const s of shifts) {
    const key = rowIdOf(s);
    if (!known.has(key)) continue;
    const list = byRow.get(key);
    if (list) list.push(s);
    else byRow.set(key, [s]);
  }
  const out: OrderedPiece[] = [];
  for (const rowId of rows) {
    const list = [...(byRow.get(rowId) ?? [])].sort(
      (a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    for (const s of list) {
      for (const seg of segmentsOf(s.start, s.end, days)) {
        out.push({ key: pieceKey(s.id, seg.dayIndex), id: s.id, rowId });
      }
    }
  }
  return out;
}
