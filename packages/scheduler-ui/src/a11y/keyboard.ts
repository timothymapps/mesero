// Keyboard commands for a focused shift (T524). Pure: a KeyboardEvent-shaped object becomes a command, and a command
// becomes a Plan through the same gestures.ts functions the pointer path uses, so keyboard edits are validated,
// snapped and clamped exactly like drags. A null plan means "nothing to do" and no host handler runs.
import { planMove, planResize, type Plan } from '../interactions/gestures';
import { totalMinutes, type Edge, type Grid } from '../interactions/geometry';
import type { SchedulerShift } from '../types';
import { OPEN_ROW } from './order';

export type KeyCommand =
  | { type: 'move'; dir: -1 | 1 }
  | { type: 'row'; dir: -1 | 1 }
  | { type: 'resize'; edge: Edge; dir: -1 | 1 }
  | { type: 'select' }
  | { type: 'delete' }
  | { type: 'jump'; to: 'first' | 'last' };

export interface KeyLike {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/**
 * Arrows: left/right move one snap; up/down change row. Shift+left/right resize the end; Alt+Shift+left/right
 * resize the start. Enter selects, Delete/Backspace deletes, Home/End jump within the row.
 */
export function commandOf(e: KeyLike): KeyCommand | null {
  if (e.ctrlKey || e.metaKey) return null;
  switch (e.key) {
    case 'ArrowLeft':
    case 'ArrowRight': {
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (e.shiftKey) return { type: 'resize', edge: e.altKey ? 'start' : 'end', dir };
      if (e.altKey) return null;
      return { type: 'move', dir };
    }
    case 'ArrowUp':
    case 'ArrowDown':
      if (e.shiftKey || e.altKey) return null;
      return { type: 'row', dir: e.key === 'ArrowUp' ? -1 : 1 };
    case 'Home':
      return { type: 'jump', to: 'first' };
    case 'End':
      return { type: 'jump', to: 'last' };
    case 'Enter':
      return { type: 'select' };
    case 'Delete':
    case 'Backspace':
      return { type: 'delete' };
    default:
      return null;
  }
}

export interface KeyContext {
  grid: Grid;
  /** Row ids in visual order (see order.ts rowOrder). */
  rows: readonly string[];
}

/**
 * The plan for a move, resize or row change. Editing commands only; other commands return null.
 * Horizontal steps reuse planMove/planResize with the track width set to the whole timeline, so one pixel is one
 * minute and a step of `snap` minutes is exactly one snap (the same snapping and min-length rules as the pointer).
 */
export function planKey(cmd: KeyCommand, shift: SchedulerShift, ctx: KeyContext): Plan | null {
  const { grid } = ctx;
  const width = totalMinutes(grid);
  switch (cmd.type) {
    case 'move':
      return planMove(shift, shift.resourceId, cmd.dir * grid.snap, width, grid);
    case 'resize':
      return planResize(shift, cmd.edge, cmd.dir * grid.snap, width, grid);
    case 'row': {
      if (shift.readOnly) return null;
      const i = ctx.rows.indexOf(shift.resourceId ?? OPEN_ROW);
      const target = i < 0 ? undefined : ctx.rows[i + cmd.dir];
      if (target === undefined) return null;
      const resourceId = target === OPEN_ROW ? null : target;
      // Same times: a row change never re-snaps the start.
      return { type: 'move', id: shift.id, version: shift.version, resourceId, start: shift.start, end: shift.end };
    }
    default:
      return null;
  }
}
