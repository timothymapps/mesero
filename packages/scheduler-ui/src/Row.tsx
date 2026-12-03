// One timeline row (the open-shift row or one person). Memoised, so a change to one person's shifts re-renders
// only that row. Overlapping blocks of the same row stack in sub-lanes (assignLanes).
import { memo, useMemo } from 'react';
import { ShiftBlock } from './ShiftBlock';
import { ES_PR } from './strings';
import { assignLanes, segmentsOf, type ViewDay } from './time';
import type { SchedulerProps, SchedulerShift } from './types';

export const OPEN_ROW = '__open__';

export interface RowProps {
  rowId: string;
  label: string;
  total?: string;
  shifts: readonly SchedulerShift[];
  days: readonly ViewDay[];
  timezone: string;
  onSelect(id: string): void;
  renderShift?: SchedulerProps['renderShift'];
}

export const Row = memo(function Row({ rowId, label, total, shifts, days, timezone, onSelect, renderShift }: RowProps) {
  const layout = useMemo(() => {
    const { lanes, count } = assignLanes(shifts.map((s) => ({ id: s.id, start: Date.parse(s.start), end: Date.parse(s.end) })));
    const pieces = shifts.flatMap((s) =>
      segmentsOf(s.start, s.end, days).map((segment) => ({ s, segment, lane: lanes.get(s.id) ?? 0 })),
    );
    return { count, pieces };
  }, [shifts, days]);

  const who = rowId === OPEN_ROW ? ES_PR.openShifts : label;
  return (
    <div role="row" className="msu-row" data-row={rowId} style={{ ['--msu-lanes' as string]: layout.count }}>
      <div role="rowheader" className="msu-rowheader">
        <span>{label}</span>
        {total ? <span className="msu-total">{total}</span> : null}
      </div>
      <div role="presentation" className="msu-track">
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
            onSelect={onSelect}
            renderShift={renderShift}
          />
        ))}
      </div>
    </div>
  );
});
