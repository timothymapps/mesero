// Transparent layer covering an empty track (T523). Drawn under the shift blocks, so a press on a shift never
// reaches it. A pointer drag across it creates a range; the drag's activator position gives the start.
import { useDraggable } from '@dnd-kit/core';

export function createId(rowId: string): string {
  return `create:${rowId}`;
}

export function CreateLayer({ rowId, disabled = false }: { rowId: string; disabled?: boolean }) {
  const { setNodeRef, listeners } = useDraggable({
    id: createId(rowId),
    data: { kind: 'create', rowId },
    disabled,
  });
  return <div ref={setNodeRef} {...listeners} aria-hidden="true" className="msu-create-layer" />;
}
