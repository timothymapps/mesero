// Pure model of the team-by-day week view (T1203): rows, day columns, which cell a shift goes in, role filter,
// short names and the roving-focus moves. No React, so every rule is unit-tested on its own.
import { OPEN_ROW } from '../a11y/order';
import { WEEK_STRINGS } from '../strings';
import { addDays, localDateOf, mondayOf } from '../time';
import type { SchedulerResource, SchedulerShift, SchedulerTone } from '../types';

export { OPEN_ROW };

/** Pill kinds: the app's four shift states plus a neutral one for anything else (e.g. completed). */
export type WeekStatusKind = 'open' | 'confirmed' | 'pending' | 'cancelled' | 'neutral';

export interface WeekStatus {
  kind: WeekStatusKind;
  /** Visible text of the pill; colour is only supplementary. */
  label: string;
}

/** Fallback status from the widget tone, used when the host does not pass `statusOf`. */
export function statusFromTone(tone: SchedulerTone): WeekStatus | null {
  const s = WEEK_STRINGS.status;
  switch (tone) {
    case 'open':
      return { kind: 'open', label: s.open };
    case 'draft':
      return { kind: 'pending', label: s.pending };
    case 'cancelled':
      return { kind: 'cancelled', label: s.cancelled };
    case 'default':
    case 'gig':
      return { kind: 'confirmed', label: s.confirmed };
    default:
      return null;
  }
}

/** The seven local dates (Monday first) of the week containing `date`. */
export function weekDates(date: string): string[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export interface WeekRow {
  id: string;
  /** Full name (or "Sin asignar"); used in accessible names. */
  label: string;
  /** Visible short name ("Ana R."). */
  short: string;
  /** Position shown after the name ("Mesero/a"), from the resource's group. */
  role?: string;
  /**
   * Gig worker (T1300): booked from the marketplace, not on the roster. Listed in the "Gigs" group below the roster;
   * their row only shows the shifts they accepted, so it has no add buttons.
   */
  gig?: boolean;
}

/**
 * "Ana Rivera" → "Ana R.". One word stays as is. When two people would get the same short name, both keep their
 * full name, so a row is never ambiguous.
 */
export function shortNames(resources: readonly SchedulerResource[]): Map<string, string> {
  const shortOf = (label: string) => {
    const words = label.trim().split(/\s+/).filter(Boolean);
    if (words.length < 2) return label.trim();
    return `${words[0]} ${words[1]!.charAt(0).toLocaleUpperCase('es')}.`;
  };
  const counts = new Map<string, number>();
  for (const r of resources) counts.set(shortOf(r.label), (counts.get(shortOf(r.label)) ?? 0) + 1);
  return new Map(resources.map((r) => {
    const short = shortOf(r.label);
    return [r.id, (counts.get(short) ?? 0) > 1 ? r.label : short] as const;
  }));
}

/**
 * Rows top to bottom: "Sin asignar" first (open shifts are what the owner must fill), then people in host order,
 * then the gig workers (T1300) in host order. Short names are unique across both lists.
 */
export function weekRows(resources: readonly SchedulerResource[], gigs: readonly SchedulerResource[] = []): WeekRow[] {
  const shorts = shortNames([...resources, ...gigs]);
  const row = (r: SchedulerResource) => ({ id: r.id, label: r.label, short: shorts.get(r.id) ?? r.label, role: r.group });
  return [
    { id: OPEN_ROW, label: WEEK_STRINGS.unassigned, short: WEEK_STRINGS.unassigned },
    ...resources.map(row),
    ...gigs.map((r) => ({ ...row(r), gig: true })),
  ];
}

/**
 * Shifts per row and day: `cells.get(rowId)[dayIndex]`, sorted by start. A shift belongs to the local day it starts
 * on (an overnight shift is listed once). Shifts outside the week, or for people not in the rows, are left out.
 */
export function weekCells(
  shifts: readonly SchedulerShift[],
  rows: readonly WeekRow[],
  dates: readonly string[],
  tz: string,
): Map<string, SchedulerShift[][]> {
  const cells = new Map<string, SchedulerShift[][]>(rows.map((r) => [r.id, dates.map(() => [])]));
  const dayIndex = new Map(dates.map((d, i) => [d, i] as const));
  for (const s of shifts) {
    const row = cells.get(s.resourceId ?? OPEN_ROW);
    const i = dayIndex.get(localDateOf(s.start, tz));
    if (row && i !== undefined) row[i]!.push(s);
  }
  for (const row of cells.values()) {
    for (const list of row) {
      list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
  }
  return cells;
}

/**
 * Role filter ("Todos los roles" = null). Keeps the shifts whose label (the role title) is `role`, and the people
 * whose position (group) is `role` or who work at least one kept shift this week.
 */
export function filterByRole(
  resources: readonly SchedulerResource[],
  shifts: readonly SchedulerShift[],
  role: string | null,
): { resources: SchedulerResource[]; shifts: SchedulerShift[] } {
  if (role === null) return { resources: [...resources], shifts: [...shifts] };
  const kept = shifts.filter((s) => s.label === role);
  const working = new Set(kept.map((s) => s.resourceId));
  return { resources: resources.filter((r) => r.group === role || working.has(r.id)), shifts: kept };
}

// ---------------------------------------------------------------------------------------------------------------
// Roving focus. Every cell has its cards, then one "add" button, so it always has at least one stop. A stop is
// addressed by (row, col, idx); idx === cards.length is the add button.
// ---------------------------------------------------------------------------------------------------------------

export interface Stop {
  row: number;
  col: number;
  idx: number;
}

export type WeekKey = 'left' | 'right' | 'up' | 'down' | 'home' | 'end' | 'first' | 'last';

export function weekKeyOf(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): WeekKey | null {
  if (e.altKey || e.shiftKey) return null;
  const mod = e.ctrlKey || e.metaKey;
  switch (e.key) {
    case 'ArrowLeft':
      return mod ? null : 'left';
    case 'ArrowRight':
      return mod ? null : 'right';
    case 'ArrowUp':
      return mod ? null : 'up';
    case 'ArrowDown':
      return mod ? null : 'down';
    case 'Home':
      return mod ? 'first' : 'home';
    case 'End':
      return mod ? 'last' : 'end';
    default:
      return null;
  }
}

/**
 * Next stop for a key. `stops(row, col)` is the number of stops in that cell (≥ 1). Left/right keep the position in
 * the cell when the other cell has it (else its last stop); up/down walk the cell's stops, then the cell above/below.
 * At an edge the stop does not change.
 */
export function moveStop(
  from: Stop,
  key: WeekKey,
  size: { rows: number; cols: number },
  stops: (row: number, col: number) => number,
): Stop {
  const clampIdx = (row: number, col: number, idx: number) => Math.min(idx, stops(row, col) - 1);
  switch (key) {
    case 'left':
    case 'right': {
      const col = from.col + (key === 'left' ? -1 : 1);
      if (col < 0 || col >= size.cols) return from;
      return { row: from.row, col, idx: clampIdx(from.row, col, from.idx) };
    }
    case 'down':
      if (from.idx + 1 < stops(from.row, from.col)) return { ...from, idx: from.idx + 1 };
      return from.row + 1 < size.rows ? { row: from.row + 1, col: from.col, idx: 0 } : from;
    case 'up':
      if (from.idx > 0) return { ...from, idx: from.idx - 1 };
      return from.row > 0 ? { row: from.row - 1, col: from.col, idx: stops(from.row - 1, from.col) - 1 } : from;
    case 'home':
      return { row: from.row, col: 0, idx: 0 };
    case 'end':
      return { row: from.row, col: size.cols - 1, idx: 0 };
    case 'first':
      return { row: 0, col: 0, idx: 0 };
    case 'last':
      return { row: size.rows - 1, col: size.cols - 1, idx: 0 };
  }
}
