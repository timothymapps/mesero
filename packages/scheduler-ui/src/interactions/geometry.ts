// Pure pointer/time geometry for drag, resize and create (T523). No DOM, no React.
//
// Coordinates: a "global" position is minutes along the whole visible timeline, where day column i covers
// [i * windowMinutes, (i + 1) * windowMinutes). Columns are equal width on screen, so pixels map linearly onto
// this axis. Global positions convert back to ISO instants through `instantOf`, which uses the restaurant zone
// (via the ViewDay bounds from time.ts), never the browser's.
import { durationMinutes, instantAt, locate, snapMinutes, type ViewDay } from '../time';

export interface Grid {
  days: readonly ViewDay[];
  /** Nominal visible minutes per day column: (dayEndHour - dayStartHour) * 60. */
  windowMinutes: number;
  snap: 15 | 30;
}

export type Edge = 'start' | 'end';

export function gridOf(days: readonly ViewDay[], dayStartHour: number, dayEndHour: number, snap: 15 | 30): Grid {
  return { days, windowMinutes: (dayEndHour - dayStartHour) * 60, snap };
}

export function totalMinutes(grid: Grid): number {
  return grid.days.length * grid.windowMinutes;
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

/** Converts a horizontal distance in pixels over the track into visible minutes. */
export function pxToMinutes(px: number, trackWidth: number, grid: Grid): number {
  if (!(trackWidth > 0)) return 0;
  return (px / trackWidth) * totalMinutes(grid);
}

export function snapGlobal(value: number, grid: Grid): number {
  return snapMinutes(value, grid.snap);
}

/**
 * Global position of an instant. Windows are contiguous on this axis, so the hours between one window's end (02:00)
 * and the next window's start (06:00) collapse to one point: the boundary between the two columns. Instants before
 * the first window map to 0 and instants after the last map to the total.
 */
export function globalOf(iso: string, grid: Grid): number {
  const t = Date.parse(iso);
  const hit = locate(iso, grid.days);
  if (hit) return hit.dayIndex * grid.windowMinutes + hit.minutes;
  const days = grid.days;
  if (t <= days[0]!.start) return 0;
  if (t >= days[days.length - 1]!.end) return totalMinutes(grid);
  const next = days.findIndex((d) => d.start > t);
  return next * grid.windowMinutes;
}

/**
 * Day column a global position falls in. A position exactly on a column boundary belongs to the column that
 * starts there, except an `end` edge, which belongs to the column that ends there (so 02:00 closes the 18:00 day).
 * Clamped to the visible columns.
 */
export function dayIndexOf(position: number, grid: Grid, edge: Edge = 'start'): number {
  const n = grid.days.length;
  const w = grid.windowMinutes;
  if (edge === 'end' && position > 0 && position % w === 0) return clamp(position / w - 1, 0, n - 1);
  return clamp(Math.floor(position / w), 0, n - 1);
}

/** The column a dragged position lands in (week view: which day). */
export function targetDayIndex(position: number, grid: Grid): number {
  return dayIndexOf(position, grid, 'start');
}

/** ISO UTC instant for a global position, using the restaurant zone through the day window bounds. */
export function instantOf(position: number, grid: Grid, edge: Edge = 'start'): string {
  const dayIndex = dayIndexOf(position, grid, edge);
  const minutes = clamp(position - dayIndex * grid.windowMinutes, 0, grid.windowMinutes);
  return instantAt(grid.days, dayIndex, minutes);
}

export function sameInstant(a: string, b: string): boolean {
  return Date.parse(a) === Date.parse(b);
}

/**
 * Move: shifts the whole range by `deltaMinutes`, snapped, clamped to the visible timeline. The duration is kept.
 */
export function moveRange(
  startIso: string,
  endIso: string,
  deltaMinutes: number,
  grid: Grid,
): { start: string; end: string } {
  // The duration is real elapsed time (ms), so it survives the 02:00–06:00 gap; only the start is placed on the grid.
  const dur = durationMinutes(startIso, endIso);
  const total = totalMinutes(grid);
  const from = globalOf(startIso, grid);
  const at = clamp(snapGlobal(from + deltaMinutes, grid), 0, Math.max(0, total - dur));
  const start = instantOf(at, grid, 'start');
  return { start, end: new Date(Date.parse(start) + dur * 60_000).toISOString() };
}

/**
 * Resize: changes only the dragged edge, snapped. Never shorter than one snap, and the end never moves before
 * the start. The untouched edge is returned as received, so host values stay exact.
 */
export function resizeRange(
  startIso: string,
  endIso: string,
  edge: Edge,
  deltaMinutes: number,
  grid: Grid,
): { start: string; end: string } {
  const total = totalMinutes(grid);
  const snap = grid.snap;
  const from = globalOf(startIso, grid);
  const to = globalOf(endIso, grid);
  if (edge === 'start') {
    const next = clamp(snapGlobal(from + deltaMinutes, grid), 0, to - snap);
    return { start: next === from ? startIso : instantOf(next, grid, 'start'), end: endIso };
  }
  const next = clamp(snapGlobal(to + deltaMinutes, grid), from + snap, total);
  return { start: startIso, end: next === to ? endIso : instantOf(next, grid, 'end') };
}

/**
 * Create: the range between two pixel x positions measured from the track's left edge. Snapped, at least one snap
 * long, and clamped to the visible timeline. Returns null when the track has no width.
 */
export function createRange(
  fromPx: number,
  toPx: number,
  trackWidth: number,
  grid: Grid,
): { start: string; end: string } | null {
  if (!(trackWidth > 0)) return null;
  const total = totalMinutes(grid);
  const snap = grid.snap;
  const a = clamp(pxToMinutes(Math.min(fromPx, toPx), trackWidth, grid), 0, total);
  const b = clamp(pxToMinutes(Math.max(fromPx, toPx), trackWidth, grid), 0, total);
  let s = clamp(snapGlobal(a, grid), 0, total);
  let e = clamp(snapGlobal(b, grid), 0, total);
  if (e - s < snap) e = s + snap;
  if (e > total) {
    e = total;
    s = Math.max(0, e - snap);
  }
  return { start: instantOf(s, grid, 'start'), end: instantOf(e, grid, 'end') };
}
