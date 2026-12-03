// Resource timeline. Rows: "Turnos abiertos" first, then people grouped by `group` (first-seen order).
// Columns: one per day of the view (7 for week, 1 for day). Composes Header, Row and ShiftBlock.
import { useMemo } from 'react';
import { Header } from './Header';
import { Row, OPEN_ROW } from './Row';
import { ES_PR } from './strings';
import { viewDays } from './time';
import type { SchedulerProps, SchedulerResource, SchedulerShift } from './types';

export function Scheduler(props: SchedulerProps) {
  const { timezone, view, date, resources, shifts, dayStartHour = 6, dayEndHour = 26, onSelect, renderShift } = props;
  const days = useMemo(
    () => viewDays(view, date, timezone, dayStartHour, dayEndHour),
    [view, date, timezone, dayStartHour, dayEndHour],
  );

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
    <div
      role="grid"
      aria-label={ES_PR.scheduleLabel}
      className="msu-grid"
      aria-busy={props.busy ? 'true' : undefined}
      aria-rowcount={resources.length + 2}
      aria-colcount={days.length + 1}
    >
      <Header
        days={days}
        timezone={timezone}
        dayStartHour={dayStartHour}
        dayEndHour={dayEndHour}
        dayTotals={props.dayTotals}
      />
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
