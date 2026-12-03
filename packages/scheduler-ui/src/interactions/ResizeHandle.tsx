// Edge handle for resizing a shift (T523). Pointer only: keyboard resize is T524, so the handle is hidden from
// assistive tech and carries no tab stop. Its listeners are spread without dnd-kit's role/tabIndex attributes.
import { useDraggable } from '@dnd-kit/core';
import type { CSSProperties } from 'react';
import type { Edge } from './geometry';

export interface ResizeHandleProps {
  shiftId: string;
  edge: Edge;
  /** Horizontal position of the edge, in percent of the track. */
  x: number;
  lane: number;
}

export function resizeId(shiftId: string, edge: Edge): string {
  return `resize:${shiftId}:${edge}`;
}

export function ResizeHandle({ shiftId, edge, x, lane }: ResizeHandleProps) {
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({
    id: resizeId(shiftId, edge),
    data: { kind: 'resize', shiftId, edge },
  });
  const style = {
    left: `${x}%`,
    ['--msu-lane' as string]: lane,
    transform: transform ? `translate3d(${transform.x}px, 0, 0)` : undefined,
  } as CSSProperties;
  return (
    <span
      ref={setNodeRef}
      {...listeners}
      aria-hidden="true"
      className={`msu-handle msu-handle-${edge}${isDragging ? ' msu-dragging' : ''}`}
      style={style}
      data-handle={edge}
    />
  );
}
