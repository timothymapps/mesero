// One timeline row (the open-shift row or one person). Memoised, so a change to one person's shifts re-renders
// only that row. Overlapping blocks of the same row stack in sub-lanes (assignLanes). The row is a drop target
// for moves (id = resource id, or OPEN_ROW); an empty track has a create layer under its shifts.
import { useDroppable } from '@dnd-kit/core';
import { memo, useMemo } from 'react';
import { CreateLayer } from './interactions/CreateLayer';
import type { Placement } from './interactions/useOptimistic';
import { ShiftBlock } from './ShiftBlock';
import { ES_PR } from './strings';
import { assignLanes, segmentsOf, type ViewDay } from './time';
import type { SchedulerProps, SchedulerShift } from './types';

export const OPEN_ROW = '__open__';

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
      </div>
      <div role="presentation" className="msu-track">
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
            key={`${s.id}:${segment.dayIndex}`}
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
          />
        ))}
      </div>
    </div>
  );
});
