// One timeline row (the open-shift row or one person). Memoised, so a change to one person's shifts re-renders
// only that row. Overlapping blocks of the same row stack in sub-lanes (assignLanes). The row is a drop target
// for moves (id = resource id, or OPEN_ROW); an empty track has a create layer under its shifts.
import { useDroppable } from '@dnd-kit/core';
import { memo, useMemo } from 'react';
import type { KeyboardEvent } from 'react';
import { OPEN_ROW, pieceKey } from './a11y/order';
import { CreateLayer } from './interactions/CreateLayer';
import type { Placement } from './interactions/useOptimistic';
import { ShiftBlock } from './ShiftBlock';
import { ES_PR } from './strings';
import { assignLanes, segmentsOf, type ViewDay } from './time';
import type { SchedulerCellNote, SchedulerProps, SchedulerShift } from './types';

export { OPEN_ROW };

/** The resource id a row stands for (null for the open-shift row). */
export function resourceOfRow(rowId: string): string | null {
  return rowId === OPEN_ROW ? null : rowId;
}

export interface RowProps {
  rowId: string;
  label: string;
  total?: string;
  shifts: readonly SchedulerShift[];
  days: readonly ViewDay[];
  timezone: string;
  /** False while busy or read-only scheduler: no drag, no create. */
  interactive: boolean;
  pending: ReadonlySet<string>;
  /** The creation ghost, only when it targets this row. */
  draft?: Placement | null;
  onSelect(id: string): void;
  renderShift?: SchedulerProps['renderShift'];
  /** Roving tab stop: the piece key (order.ts pieceKey) that is tabbable, or null when it is not in this row. */
  tabStopKey?: string | null;
  /** Keyboard handlers (T524). Must be stable so memoised rows do not re-render on every change. */
  onShiftKey?(event: KeyboardEvent<HTMLButtonElement>, id: string): void;
  onShiftFocus?(key: string): void;
  /** Availability cues for this person by day (T1604); absent for the open-shift row. */
  notes?: Readonly<Record<string, SchedulerCellNote>>;
  /** Short line under the name (T1604), e.g. "Sin disponibilidad compartida". */
  rowNote?: string;
}

export const Row = memo(function Row({
  rowId,
  label,
  total,
  shifts,
  days,
  timezone,
  interactive,
  pending,
  draft,
  onSelect,
  renderShift,
  tabStopKey = null,
  onShiftKey,
  onShiftFocus,
  notes,
  rowNote,
}: RowProps) {
  const { setNodeRef } = useDroppable({ id: rowId });
  const layout = useMemo(() => {
    const { lanes, count } = assignLanes(shifts.map((s) => ({ id: s.id, start: Date.parse(s.start), end: Date.parse(s.end) })));
    const pieces = shifts.flatMap((s) =>
      segmentsOf(s.start, s.end, days).map((segment) => ({ s, segment, lane: lanes.get(s.id) ?? 0 })),
    );
    const ghost = draft ? segmentsOf(draft.start, draft.end, days) : [];
    return { count, pieces, ghost };
  }, [shifts, days, draft]);

  const who = rowId === OPEN_ROW ? ES_PR.openShifts : label;
  return (
    <div
      ref={setNodeRef}
      role="row"
      className="msu-row"
      data-row={rowId}
      style={{ ['--msu-lanes' as string]: layout.count }}
    >
      <div role="rowheader" className="msu-rowheader">
        <span>{label}</span>
        {total ? <span className="msu-total">{total}</span> : null}
        {rowNote ? <span className="msu-rownote">{rowNote}</span> : null}
      </div>
      <div role="presentation" className="msu-track">
        {/* T1604: availability by day, under the shifts. Shaded only when available; the text is always printed. */}
        {days.map((day, i) => {
          const note = notes?.[day.date];
          if (!note) return null;
          return (
            <div
              key={`avail:${day.date}`}
              role="presentation"
              className={note.available ? 'msu-avail msu-avail-on' : 'msu-avail'}
              data-date={day.date}
              data-available={String(note.available)}
              style={{ left: `${(i / days.length) * 100}%`, width: `${(1 / days.length) * 100}%` }}
            >
              <span className="msu-avail-note">{note.text}</span>
            </div>
          );
        })}
        {interactive ? <CreateLayer rowId={rowId} /> : null}
        {layout.ghost.map((segment) => (
          <div
            key={`draft:${segment.dayIndex}`}
            aria-hidden="true"
            className="msu-ghost"
            style={{
              left: `${((segment.dayIndex + segment.startFrac) / days.length) * 100}%`,
              width: `${((segment.endFrac - segment.startFrac) / days.length) * 100}%`,
            }}
          >
            {ES_PR.newShift}
          </div>
        ))}
        {layout.pieces.map(({ s, segment, lane }) => (
          <ShiftBlock
            key={pieceKey(s.id, segment.dayIndex)}
            shift={s}
            segment={segment}
            day={days[segment.dayIndex]!}
            dayCount={days.length}
            lane={lane}
            timezone={timezone}
            who={who}
            interactive={interactive}
            pending={pending.has(s.id)}
            onSelect={onSelect}
            renderShift={renderShift}
            tabStop={tabStopKey === pieceKey(s.id, segment.dayIndex)}
            onKey={onShiftKey}
            onFocusPiece={onShiftFocus}
          />
        ))}
      </div>
    </div>
  );
});
