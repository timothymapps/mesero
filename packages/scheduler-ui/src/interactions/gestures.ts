// Turns a finished gesture into the payload for one host handler (T523). Pure: the React layer only collects
// the pixel delta, the track width and the target row, then calls these. A null plan means "nothing to do"
// (no change, read-only shift, no target), so no handler runs.
import type { SchedulerShift } from '../types';
import { createRange, moveRange, pxToMinutes, resizeRange, sameInstant, type Edge, type Grid } from './geometry';

export type Plan =
  | { type: 'move'; id: string; version: number; resourceId: string | null; start: string; end: string }
  | { type: 'resize'; id: string; version: number; start: string; end: string }
  | { type: 'create'; resourceId: string | null; start: string; end: string };

/** Move a shift by `deltaPx` and drop it on row `resourceId` (null = "Turnos abiertos"). */
export function planMove(
  shift: SchedulerShift,
  resourceId: string | null,
  deltaPx: number,
  trackWidth: number,
  grid: Grid,
): Plan | null {
  if (shift.readOnly) return null;
  const { start, end } = moveRange(shift.start, shift.end, pxToMinutes(deltaPx, trackWidth, grid), grid);
  const unchanged = resourceId === shift.resourceId && sameInstant(start, shift.start) && sameInstant(end, shift.end);
  if (unchanged) return null;
  return { type: 'move', id: shift.id, version: shift.version, resourceId, start, end };
}

/** Drag one edge of a shift by `deltaPx`. */
export function planResize(
  shift: SchedulerShift,
  edge: Edge,
  deltaPx: number,
  trackWidth: number,
  grid: Grid,
): Plan | null {
  if (shift.readOnly) return null;
  const { start, end } = resizeRange(shift.start, shift.end, edge, pxToMinutes(deltaPx, trackWidth, grid), grid);
  if (sameInstant(start, shift.start) && sameInstant(end, shift.end)) return null;
  return { type: 'resize', id: shift.id, version: shift.version, start, end };
}

/** Create a shift on row `resourceId` from the pointer x positions (px from the track's left edge). */
export function planCreate(
  resourceId: string | null,
  fromPx: number,
  toPx: number,
  trackWidth: number,
  grid: Grid,
): Plan | null {
  const range = createRange(fromPx, toPx, trackWidth, grid);
  if (!range) return null;
  return { type: 'create', resourceId, ...range };
}
