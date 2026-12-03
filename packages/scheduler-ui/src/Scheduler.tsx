// Resource timeline. Rows: "Turnos abiertos" first, then people grouped by `group` (first-seen order).
// Columns: one per day of the view (7 for week, 1 for day). Composes Header, Row and ShiftBlock.
// Drag (move, resize, create) is wired here: DndContext + optimistic overlay. Handlers run only on drop.
import { DndContext, pointerWithin, type DragEndEvent } from '@dnd-kit/core';
import { useMemo, useRef } from 'react';
import { gridOf } from './interactions/geometry';
import { planCreate, planMove, planResize, type Plan } from './interactions/gestures';
import { useSchedulerSensors } from './interactions/sensors';
import { useOptimisticShifts } from './interactions/useOptimistic';
import { Header } from './Header';
import { OPEN_ROW, Row, resourceOfRow } from './Row';
import { ES_PR } from './strings';
import { viewDays } from './time';
import type { SchedulerProps, SchedulerResource, SchedulerShift } from './types';

type DragData =
  | { kind: 'move'; shiftId: string }
  | { kind: 'resize'; shiftId: string; edge: 'start' | 'end' }
  | { kind: 'create'; rowId: string };

function clientX(event: Event | null | undefined): number {
  if (!event) return 0;
  if ('clientX' in event) return (event as MouseEvent).clientX;
  const touch = (event as TouchEvent).touches?.[0];
  return touch ? touch.clientX : 0;
}

function trackWidth(root: HTMLElement | null): number {
  return root?.querySelector<HTMLElement>('.msu-track')?.getBoundingClientRect().width ?? 0;
}

function logRejected(_error: unknown) {
  // A rejection is the host's to explain (it shows the Spanish message in its handler); the widget's only job is
  // the rollback, already done. Nothing is logged: errors may carry service details that don't belong in a console.
}

export function Scheduler(props: SchedulerProps) {
  const { timezone, view, date, resources, shifts, onSelect, renderShift } = props;
  const dayStartHour = props.dayStartHour ?? 6;
  const dayEndHour = props.dayEndHour ?? 26;
  const snap = props.snapMinutes ?? 15;
  const busy = props.busy ?? false;

  const days = useMemo(
    () => viewDays(view, date, timezone, dayStartHour, dayEndHour),
    [view, date, timezone, dayStartHour, dayEndHour],
  );
  const grid = useMemo(() => gridOf(days, dayStartHour, dayEndHour, snap), [days, dayStartHour, dayEndHour, snap]);

  const rootRef = useRef<HTMLDivElement>(null);
  const optimistic = useOptimisticShifts(shifts);
  const visible = optimistic.shifts;
  const sensors = useSchedulerSensors();

  const byId = useMemo(() => new Map(visible.map((s) => [s.id, s] as const)), [visible]);

  const byRow = useMemo(() => {
    const m = new Map<string, SchedulerShift[]>();
    for (const s of visible) {
      const key = s.resourceId ?? OPEN_ROW;
      const list = m.get(key);
      if (list) list.push(s);
      else m.set(key, [s]);
    }
    return m;
  }, [visible]);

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

  const draftRow = optimistic.draft ? (optimistic.draft.resourceId ?? OPEN_ROW) : null;

  function submit(plan: Plan) {
    if (plan.type === 'create') {
      const placement = { resourceId: plan.resourceId, start: plan.start, end: plan.end };
      optimistic.create(placement, () => props.onCreate(placement)).catch(logRejected);
    } else if (plan.type === 'move') {
      const placement = { resourceId: plan.resourceId, start: plan.start, end: plan.end };
      optimistic
        .change(plan.id, placement, () => props.onMove({ id: plan.id, version: plan.version, ...placement }))
        .catch(logRejected);
    } else {
      const placement = { resourceId: byId.get(plan.id)?.resourceId ?? null, start: plan.start, end: plan.end };
      optimistic
        .change(plan.id, placement, () =>
          props.onResize({ id: plan.id, version: plan.version, start: plan.start, end: plan.end }),
        )
        .catch(logRejected);
    }
  }

  function handleDragEnd({ active, over, delta, activatorEvent }: DragEndEvent) {
    const data = active.data.current as DragData | undefined;
    if (!data || busy) return;
    let plan: Plan | null = null;
    if (data.kind === 'create') {
      const rect = active.rect.current.initial;
      if (!rect) return;
      const from = clientX(activatorEvent) - rect.left;
      plan = planCreate(resourceOfRow(data.rowId), from, from + delta.x, rect.width, grid);
    } else {
      const shift = byId.get(data.shiftId);
      if (!shift) return;
      const width = trackWidth(rootRef.current);
      if (data.kind === 'move') {
        if (!over) return;
        plan = planMove(shift, resourceOfRow(String(over.id)), delta.x, width, grid);
      } else {
        plan = planResize(shift, data.edge, delta.x, width, grid);
      }
    }
    if (plan) submit(plan);
  }

  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragEnd={handleDragEnd}>
      <div
        ref={rootRef}
        role="grid"
        aria-label={ES_PR.scheduleLabel}
        className="msu-grid"
        aria-busy={busy ? 'true' : undefined}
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
          shifts={byRow.get(OPEN_ROW) ?? []}
          days={days}
          timezone={timezone}
          interactive={!busy}
          pending={optimistic.pending}
          draft={draftRow === OPEN_ROW ? optimistic.draft : null}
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
                shifts={byRow.get(r.id) ?? []}
                days={days}
                timezone={timezone}
                interactive={!busy}
                pending={optimistic.pending}
                draft={draftRow === r.id ? optimistic.draft : null}
                onSelect={onSelect}
                renderShift={renderShift}
              />
            ))}
          </div>
        ))}
      </div>
    </DndContext>
  );
}
