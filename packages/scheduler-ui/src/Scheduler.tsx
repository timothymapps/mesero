// Resource timeline (T520 prototype; T522–T524 build it out). Rows = "Turnos abiertos" + people grouped by
// `group`; columns = days of the view. A shift is an absolutely positioned button inside its row, sized by
// percentage, split at day-window edges (overnight service). Rows are memoised by their own shifts, so a
// change to one person's shifts re-renders one row.
import { memo, useMemo } from 'react';
import { ES_PR } from './strings';
import { assignLanes, formatClock, segmentsOf, viewDays, type ViewDay } from './time';
import type { SchedulerProps, SchedulerResource, SchedulerShift } from './types';

const OPEN_ROW = '__open__';

interface RowProps {
  rowId: string;
  label: string;
  total?: string;
  shifts: readonly SchedulerShift[];
  days: readonly ViewDay[];
  timezone: string;
  onSelect(id: string): void;
  renderShift?: SchedulerProps['renderShift'];
}

const Row = memo(function Row({ rowId, label, total, shifts, days, timezone, onSelect, renderShift }: RowProps) {
  const pieces = useMemo(() => {
    const items = shifts.map((s) => ({ id: s.id, start: Date.parse(s.start), end: Date.parse(s.end) }));
    const { lanes, count } = assignLanes(items);
    return {
      count,
      list: shifts.flatMap((s) =>
        segmentsOf(s.start, s.end, days).map((seg) => ({ s, seg, lane: lanes.get(s.id) ?? 0 })),
      ),
    };
  }, [shifts, days]);

  const n = days.length;
  return (
    <div role="row" className="msu-row" data-row={rowId} style={{ ['--msu-lanes' as string]: pieces.count }}>
      <div role="rowheader" className="msu-rowheader">
        <span>{label}</span>
        {total ? <span className="msu-total">{total}</span> : null}
      </div>
      <div role="gridcell" className="msu-track" aria-label={label}>
        {pieces.list.map(({ s, seg, lane }) => {
          const left = ((seg.dayIndex + seg.startFrac) / n) * 100;
          const width = ((seg.endFrac - seg.startFrac) / n) * 100;
          const day = days[seg.dayIndex]!;
          const weekday = ES_PR.weekdays[(new Date(`${day.date}T12:00:00Z`).getUTCDay() + 6) % 7]!;
          const name = ES_PR.shiftLabel(
            s.label,
            weekday,
            formatClock(Date.parse(s.start), timezone),
            formatClock(Date.parse(s.end), timezone),
            rowId === OPEN_ROW ? ES_PR.openShifts : label,
          );
          return (
            <button
              key={`${s.id}:${seg.dayIndex}`}
              type="button"
              className={`msu-shift msu-tone-${s.tone}${seg.clippedStart ? ' msu-clip-start' : ''}${seg.clippedEnd ? ' msu-clip-end' : ''}`}
              style={{ left: `${left}%`, width: `${width}%`, ['--msu-lane' as string]: lane }}
              aria-label={[name, ES_PR.tones[s.tone]].filter(Boolean).join(', ')}
              data-shift={s.id}
              onClick={() => onSelect(s.id)}
            >
              {renderShift ? renderShift(s) : s.label}
            </button>
          );
        })}
      </div>
    </div>
  );
});

export function Scheduler(props: SchedulerProps) {
  const { timezone, view, date, resources, shifts, dayStartHour = 6, dayEndHour = 26, onSelect, renderShift } = props;
  const days = useMemo(() => viewDays(view, date, timezone, dayStartHour, dayEndHour), [view, date, timezone, dayStartHour, dayEndHour]);

  const byRow = useMemo(() => {
    const m = new Map<string, SchedulerShift[]>();
    for (const s of shifts) {
      const key = s.resourceId ?? OPEN_ROW;
      const list = m.get(key);
      if (list) list.push(s);
      else m.set(key, [s]);
    }
    return m;
  }, [shifts]);

  const groups = useMemo(() => {
    const g = new Map<string, SchedulerResource[]>();
    for (const r of resources) {
      const key = r.group ?? ES_PR.noGroup;
      const list = g.get(key);
      if (list) list.push(r);
      else g.set(key, [r]);
    }
    return [...g.entries()];
  }, [resources]);

  const empty: SchedulerShift[] = [];
  return (
    <div role="grid" className="msu-grid" aria-busy={props.busy || undefined} aria-rowcount={resources.length + 1}>
      <div role="row" className="msu-row msu-header">
        <div role="columnheader" className="msu-rowheader">
          {ES_PR.resource}
        </div>
        <div className="msu-days" style={{ gridTemplateColumns: `repeat(${days.length}, 1fr)` }}>
          {days.map((d, i) => (
            <div role="columnheader" key={d.date} className="msu-day">
              <span>
                {ES_PR.weekdays[view === 'week' ? i : (new Date(`${d.date}T12:00:00Z`).getUTCDay() + 6) % 7]} {d.date.slice(8)}
              </span>
              {props.dayTotals?.[d.date] ? <span className="msu-total">{props.dayTotals[d.date]}</span> : null}
            </div>
          ))}
        </div>
      </div>
      <Row
        rowId={OPEN_ROW}
        label={ES_PR.openShifts}
        shifts={byRow.get(OPEN_ROW) ?? empty}
        days={days}
        timezone={timezone}
        onSelect={onSelect}
        renderShift={renderShift}
      />
      {groups.map(([group, list]) => (
        <div role="rowgroup" key={group} aria-label={group} className="msu-group">
          {list.map((r) => (
            <Row
              key={r.id}
              rowId={r.id}
              label={r.label}
              total={props.resourceTotals?.[r.id]}
              shifts={byRow.get(r.id) ?? empty}
              days={days}
              timezone={timezone}
              onSelect={onSelect}
              renderShift={renderShift}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
