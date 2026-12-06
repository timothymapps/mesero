// FLIP helpers for the scheduler (T1813): measure where cards are, then animate them from the old spot to the new one
// with the Web Animations API. Plain DOM, no dependency. Positions are relative to an origin element (the grid), so
// they do not change when the surrounding box scrolls. Everything here is a no-op under reduced motion, and the
// Scheduler never calls it while a drag is in progress (see Scheduler.tsx).
//
// The CSS side (week slide, fade-ins, conflict cues) lives in styles.css and reads the T1810 tokens as CSS variables.
// Tailwind classes would not be generated here: apps/web's content globs do not scan packages/scheduler-ui.

export type Positions = Map<string, { x: number; y: number }>;

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

/** True when the visitor asked for less motion. False when matchMedia is missing (tests, very old browsers). */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCED_QUERY).matches;
}

/** Reads a motion token (a CSS variable on :root) with a fallback for when the web app's tokens are not loaded. */
function token(name: string, fallback: string): string {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function offsetOf(origin: Element, el: Element): { x: number; y: number } {
  const o = origin.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: r.left - o.left, y: r.top - o.top };
}

/**
 * Where each element matching `selector` sits, keyed by the value of `attr` (e.g. `data-key`), relative to `origin`.
 * Call it before a change and pass the result to `playFlip` after the DOM has updated.
 */
export function snapshotPositions(origin: Element, selector: string, attr: string): Positions {
  const positions: Positions = new Map();
  for (const el of origin.querySelectorAll<HTMLElement>(selector)) {
    const key = el.getAttribute(attr);
    if (key) positions.set(key, offsetOf(origin, el));
  }
  return positions;
}

/**
 * FLIP: for each element that was in `before` and has moved, animate from its old offset back to its new one.
 * Returns how many elements were animated. Does nothing when `skip` is set (a drag is active), when the visitor
 * prefers reduced motion, or when the environment has no Web Animations API.
 */
export function playFlip(
  origin: Element,
  before: Positions,
  selector: string,
  attr: string,
  options: { skip?: boolean } = {},
): number {
  if (options.skip || prefersReducedMotion()) return 0;
  let animated = 0;
  const duration = parseFloat(token('--motion-duration-base', '200ms')) || 200;
  const easing = token('--motion-ease-standard', 'cubic-bezier(0.2, 0, 0, 1)');
  for (const el of origin.querySelectorAll<HTMLElement>(selector)) {
    const key = el.getAttribute(attr);
    const from = key ? before.get(key) : undefined;
    if (!from || typeof el.animate !== 'function') continue;
    const to = offsetOf(origin, el);
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], {
      duration,
      easing,
    });
    animated += 1;
  }
  return animated;
}

/** Stops any running motion inside `origin` (used when a drag starts, so a flip never fights the pointer). */
export function cancelMotion(origin: Element): void {
  if (typeof origin.getAnimations !== 'function') return;
  for (const animation of origin.getAnimations({ subtree: true })) animation.cancel();
}
