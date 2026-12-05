// One shift segment inside a row: a gridcell wrapper around a positioned button. A shift that crosses a day
// window edge gives one block per day (see segmentsOf). Tone is shown by colour, border style and a visible tag.
// Interactive blocks (not readOnly, not busy) are draggable to move; their first and last pieces get edge handles.
import { useDraggable } from '@dnd-kit/core';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { pieceKey } from './a11y/order';
import { ResizeHandle } from './interactions/ResizeHandle';
import { ES_PR } from './strings';
import { formatClock, formatShortRange, type Segment, type ViewDay } from './time';
import type { SchedulerShift } from './types';
import { weekdayLabel } from './Header';

export interface ShiftBlockProps {
  shift: SchedulerShift;
  segment: Segment;
  day: ViewDay;
  dayCount: number;
  lane: number;
  timezone: string;
  /** Name of the row's person, or the open-shift label. */
  who: string;
  /** False while the scheduler is busy: no drag, no handles. */
  interactive: boolean;
  /** A host promise for this shift is outstanding (optimistic change not yet confirmed). */
  pending: boolean;
  onSelect(id: string): void;
  renderShift?(s: SchedulerShift): ReactNode;
  /** Roving tab stop of the grid (T524): exactly one piece in the grid has tabIndex 0. */
  tabStop?: boolean;
  /** Keyboard command on this shift (T524). The Scheduler decides what it means. */
  onKey?(event: KeyboardEvent<HTMLButtonElement>, id: string): void;
  /** This piece took focus; the Scheduler keeps it as the roving tab stop. */
  onFocusPiece?(key: string): void;
}

/** Host-supplied reason for a conflict, read from `meta.conflictReason` when it is a string. */
export function conflictReasonOf(s: SchedulerShift): string | undefined {
  const reason = s.meta?.conflictReason;
  return s.tone === 'conflict' && typeof reason === 'string' && reason !== '' ? reason : undefined;
}

export function moveId(shiftId: string, dayIndex: number): string {
  return `move:${shiftId}:${dayIndex}`;
}

export function ShiftBlock({
  shift: s,
  segment: seg,
  day,
  dayCount,
  lane,
  timezone,
  who,
  interactive,
  pending,
  onSelect,
  renderShift,
  tabStop = false,
  onKey,
  onFocusPiece,
}: ShiftBlockProps) {
  const editable = interactive && !s.readOnly;
  const move = useDraggable({
    id: moveId(s.id, seg.dayIndex),
    data: { kind: 'move', shiftId: s.id },
    disabled: !editable,
  });

  const left = ((seg.dayIndex + seg.startFrac) / dayCount) * 100;
  const width = ((seg.endFrac - seg.startFrac) / dayCount) * 100;
  const tone = ES_PR.tones[s.tone];
  const reason = conflictReasonOf(s);
  const name = [
    ES_PR.shiftLabel(
      s.label,
      weekdayLabel(day.date),
      formatClock(Date.parse(s.start), timezone),
      formatClock(Date.parse(s.end), timezone),
      who,
    ),
    tone,
    s.readOnly ? ES_PR.readOnly : '',
    reason ? ES_PR.conflictReason(reason) : '',
  ]
    .filter(Boolean)
    .join(', ');

  const classes = [
    'msu-shift',
    `msu-tone-${s.tone}`,
    s.readOnly ? 'msu-readonly' : '',
    seg.clippedStart ? 'msu-clip-start' : '',
    seg.clippedEnd ? 'msu-clip-end' : '',
    pending ? 'msu-pending' : '',
    move.isDragging ? 'msu-dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const style = {
    left: `${left}%`,
    width: `${width}%`,
    ['--msu-lane' as string]: lane,
    transform: move.transform ? `translate3d(${move.transform.x}px, ${move.transform.y}px, 0)` : undefined,
  } as CSSProperties;

  return (
    <div role="gridcell" className="msu-cell" aria-readonly={s.readOnly ? 'true' : undefined}>
      <button
        ref={move.setNodeRef}
        {...move.listeners}
        type="button"
        className={classes}
        style={style}
        aria-label={name}
        aria-busy={pending ? 'true' : undefined}
        title={reason}
        data-shift={s.id}
        data-key={pieceKey(s.id, seg.dayIndex)}
        data-readonly={s.readOnly ? 'true' : undefined}
        tabIndex={tabStop ? 0 : -1}
        onClick={() => onSelect(s.id)}
        onKeyDown={(event) => onKey?.(event, s.id)}
        onFocus={() => onFocusPiece?.(pieceKey(s.id, seg.dayIndex))}
      >
        {renderShift ? (
          <span className="msu-label">{renderShift(s)}</span>
        ) : (
          <>
            {/* T1307: the time comes first so a short block still says when it is; the role gives way first. */}
            <span className="msu-time">{formatShortRange(s.start, s.end, timezone)}</span>
            <span className="msu-label">{s.label}</span>
          </>
        )}
        {tone ? <span className="msu-tag">{tone}</span> : null}
        {s.readOnly ? <span className="msu-tag">{ES_PR.readOnly}</span> : null}
      </button>
      {editable && !seg.clippedStart ? <ResizeHandle shiftId={s.id} edge="start" x={left} lane={lane} /> : null}
      {editable && !seg.clippedEnd ? <ResizeHandle shiftId={s.id} edge="end" x={left + width} lane={lane} /> : null}
    </div>
  );
}
