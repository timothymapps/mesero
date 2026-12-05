'use client';

// Horizontal swipe detection on pointer events (mouse, pen and touch), shared by PhotoCarousel and ProfileSheet
// (T1702). A swipe only ever calls the `onSwipe` callback it is given: the callers use it to move between photos or
// list items, never to decide anything. Pair the element with `touch-action: pan-y` so vertical scrolling stays
// native while horizontal moves reach these handlers.
import { useRef, type MouseEvent, type PointerEvent } from 'react';

/** Minimum horizontal travel, in CSS pixels, for a swipe. */
export const SWIPE_MIN_DISTANCE = 50;

/** Gestures that start inside an element with this attribute belong to that element (e.g. the carousel). */
export const SWIPE_IGNORE_ATTR = 'data-swipe-ignore';

const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="button"], [contenteditable="true"]';

export type SwipeDirection = 'left' | 'right';

/**
 * True when a pointer moved from (x0, y0) to (x1, y1) far enough sideways, and mostly sideways, to count as a swipe.
 * "left" means the finger moved right-to-left (show the next item).
 */
export function swipeDirection(x0: number, y0: number, x1: number, y1: number): SwipeDirection | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 'left' : 'right';
}

type Options = {
  onSwipe: (direction: SwipeDirection) => void;
  /**
   * Skip gestures that start inside `[data-swipe-ignore]` (a nested swipe area) or on a control. ProfileSheet sets
   * it so a swipe on the photos, a button or a field never moves the list.
   */
  ignoreNested?: boolean;
};

/** Pointer and click-capture handlers to spread on the swipe area. */
export function useSwipe({ onSwipe, ignoreNested = false }: Options) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const swiped = useRef(false);

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      // A touch swipe usually fires no click: forget the last swipe so it cannot swallow this gesture's click.
      swiped.current = false;
      start.current = null;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (ignoreNested && event.target instanceof Element) {
        const nested = event.target.closest(`[${SWIPE_IGNORE_ATTR}]`);
        if ((nested && nested !== event.currentTarget) || event.target.closest(INTERACTIVE)) return;
      }
      start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const from = start.current;
      start.current = null;
      if (!from || from.id !== event.pointerId) return;
      const direction = swipeDirection(from.x, from.y, event.clientX, event.clientY);
      if (direction) {
        swiped.current = true;
        onSwipe(direction);
      }
    },
    onPointerCancel() {
      start.current = null;
    },
    /** A click that ends a swipe is swallowed, so letting go over a button never presses it. */
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!swiped.current) return;
      swiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
