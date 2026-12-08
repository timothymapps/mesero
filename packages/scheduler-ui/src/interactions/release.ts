// Where a drag was released (T1815). dnd-kit's drop state lags the pointer: the move that crosses the activation
// distance starts the drag without being applied, and the row under the pointer (`over`) is only updated after a
// render. A one-move drag (a browser agent) or a quick release on a busy page then dropped on the starting row with
// no delta, and nothing happened. The Scheduler records the release point itself and reads the target row from the
// rows' rectangles at that moment.

export interface Point {
  x: number;
  y: number;
}

/** Events that carry the pointer position during a drag: pointer (mouse, pen) and touch, including the release. */
export const TRACKED_EVENTS = ['pointermove', 'pointerup', 'touchmove', 'touchend'] as const;

/** Viewport position of a pointer, mouse or touch event (a touch end reads the lifted finger). Null when it has none. */
export function pointOf(event: Event | null | undefined): Point | null {
  if (!event) return null;
  if ('clientX' in event && typeof (event as MouseEvent).clientX === 'number') {
    const e = event as MouseEvent;
    return { x: e.clientX, y: e.clientY };
  }
  const t = event as TouchEvent;
  const touch = t.changedTouches?.[0] ?? t.touches?.[0];
  return touch ? { x: touch.clientX, y: touch.clientY } : null;
}

/** The `data-row` id of the row of `root` under `point`, measured now; null when the point is outside every row. */
export function rowAtPoint(root: Element, point: Point): string | null {
  for (const row of root.querySelectorAll<HTMLElement>('[data-row]')) {
    const r = row.getBoundingClientRect();
    if (point.y >= r.top && point.y < r.bottom && point.x >= r.left && point.x <= r.right) return row.dataset.row ?? null;
  }
  return null;
}
