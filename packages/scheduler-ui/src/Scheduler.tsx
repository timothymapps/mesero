// Resource timeline. Rows: "Turnos abiertos" first, then people grouped by `group` (first-seen order).
// Columns: one per day of the view (7 for week, 1 for day). Composes Header, Row and ShiftBlock.
// Drag (move, resize, create) is wired here: DndContext + optimistic overlay. Handlers run only on drop.
// Keyboard (T524): arrows, Shift/Alt+Shift resize, Enter, Delete, Home/End on a focused shift go through the same
// plan + optimistic path as drops. Roving tabindex, a focus-keeping rule and a live region live here too.
import { DndContext, pointerWithin, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { clockRangeText, rowNameText, whenText } from './a11y/announce';
import { commandOf, planKey } from './a11y/keyboard';
import { groupResources, OPEN_ROW, rowIdOf, rowOrder, visualOrder } from './a11y/order';
import { useOptimisticRemoval } from './a11y/useOptimisticRemoval';
import { gridOf } from './interactions/geometry';
import { planCreate, planMove, planResize, type Plan } from './interactions/gestures';
import { pointOf, rowAtPoint, TRACKED_EVENTS, type Point } from './interactions/release';
import { useSchedulerSensors } from './interactions/sensors';
import { useOptimisticShifts } from './interactions/useOptimistic';
import { cancelMotion, playFlip, prefersReducedMotion, snapshotPositions, type Positions } from './motion/flip';
import { Header } from './Header';
import { Row, resourceOfRow } from './Row';
import { ES_PR } from './strings';
import { viewDays } from './time';
import type { SchedulerProps, SchedulerShift } from './types';

type DragData =
  | { kind: 'move'; shiftId: string }
  | { kind: 'resize'; shiftId: string; edge: 'start' | 'end' }
  | { kind: 'create'; rowId: string };

/** The drag in progress (T1815): what is dragged, where the press was, and the last pointer position seen. */
interface ActiveDrag {
  data: DragData;
  rect: DragStartEvent['active']['rect'];
  activatorEvent: Event;
  start: Point;
  /** Sideways scroll of the grid's box at the start. */
  scrollLeft: number;
  last: Point | null;
}

/** dnd-kit's view of the drop, used only when the release point is unknown. */
interface DropFallback {
  dx: number;
  overId: string | null;
}

/** No-break space, appended to every other announcement so a repeated message is spoken again. */
const SR_PAD = String.fromCharCode(160);

/** Shift pieces, keyed by their data-key (see ShiftBlock). The FLIP selector for moves (T1813). */
const PIECE = '.msu-shift[data-key]';
/** A FLIP is only played for a change that follows a drop or key move within this window (a stale one is dropped). */
const FLIP_WINDOW_MS = 1000;

function clientX(event: Event | null | undefined): number {
  if (!event) return 0;
  if ('clientX' in event) return (event as MouseEvent).clientX;
  const touch = (event as TouchEvent).touches?.[0];
  return touch ? touch.clientX : 0;
}

function trackWidth(root: HTMLElement | null): number {
  return root?.querySelector<HTMLElement>('.msu-track')?.getBoundingClientRect().width ?? 0;
}

/** The create layer of a row, measured now: the start of a drag-create when dnd-kit has not measured it yet. */
function createLayerRect(root: HTMLElement | null, rowId: string): DOMRect | null {
  const row = Array.from(root?.querySelectorAll<HTMLElement>('[data-row]') ?? []).find((el) => el.dataset.row === rowId);
  return row?.querySelector('.msu-create-layer')?.getBoundingClientRect() ?? null;
}

/** Sideways scroll of the grid's box (T1307); a drag that scrolls it moves the shift in time by as much. */
function scrollLeftOf(root: HTMLElement | null): number {
  return root?.parentElement?.scrollLeft ?? 0;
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
  const wrapRef = useRef<HTMLDivElement>(null);
  // Motion (T1813): nothing animates while a drag is active. The drag flag is a ref and a data attribute on the
  // wrapper (no re-render per drag). `pendingFlip` holds where the pieces were at the drop, so the optimistic commit
  // can animate them to their new slots.
  const dragging = useRef(false);
  const pendingFlip = useRef<{ at: number; positions: Positions } | null>(null);
  // T1815: the active drag, where it started and where the pointer was last seen (see interactions/release.ts).
  const drag = useRef<ActiveDrag | null>(null);
  const optimistic = useOptimisticShifts(shifts);
  const removal = useOptimisticRemoval(shifts);
  const visible = useMemo(
    () => optimistic.shifts.filter((s) => !removal.hidden.has(s.id)),
    [optimistic.shifts, removal.hidden],
  );
  const sensors = useSchedulerSensors();

  useLayoutEffect(() => {
    const pending = pendingFlip.current;
    pendingFlip.current = null;
    if (!pending || !rootRef.current || Date.now() - pending.at > FLIP_WINDOW_MS) return;
    playFlip(rootRef.current, pending.positions, PIECE, 'data-key', { skip: dragging.current });
  }, [visible]);

  /** Records where the pieces are now, before a change; the next commit with new shifts animates from there. */
  function captureMotion() {
    if (!rootRef.current || prefersReducedMotion()) return;
    pendingFlip.current = { at: Date.now(), positions: snapshotPositions(rootRef.current, PIECE, 'data-key') };
  }

  // T1815: the drop runs from the release itself. Listening on the window in the capture phase runs before dnd-kit's
  // own document listeners; dnd-kit's onDragEnd is only a fallback (it is skipped when the release comes before React
  // rendered the drag start). The listener is stable, so the same function is removed that was added; the drop it
  // calls is the latest one (dropRef, updated after each commit).
  const dropRef = useRef<(fallback?: DropFallback) => void>(() => undefined);
  const trackPointer = useCallback((event: Event) => {
    const active = drag.current;
    if (!active) return;
    const point = pointOf(event);
    if (point) active.last = point;
    if (event.type === 'pointerup' || event.type === 'touchend') dropRef.current();
  }, []);
  const stopTracking = useCallback(() => {
    for (const type of TRACKED_EVENTS) window.removeEventListener(type, trackPointer, true);
  }, [trackPointer]);
  useEffect(() => stopTracking, [stopTracking]);

  function beginDrag({ active, activatorEvent }: DragStartEvent) {
    stopTracking();
    const data = active.data.current as DragData | undefined;
    const start = pointOf(activatorEvent);
    drag.current = data && start ? { data, rect: active.rect, activatorEvent, start, scrollLeft: scrollLeftOf(rootRef.current), last: null } : null;
    if (drag.current) for (const type of TRACKED_EVENTS) window.addEventListener(type, trackPointer, true);
    dragging.current = true;
    wrapRef.current?.setAttribute('data-dragging', '');
    pendingFlip.current = null;
    if (rootRef.current) cancelMotion(rootRef.current);
  }

  function endDrag() {
    stopTracking();
    drag.current = null;
    dragging.current = false;
    wrapRef.current?.removeAttribute('data-dragging');
  }

  const byId = useMemo(() => new Map(visible.map((s) => [s.id, s] as const)), [visible]);

  const byRow = useMemo(() => {
    const m = new Map<string, SchedulerShift[]>();
    for (const s of visible) {
      const key = rowIdOf(s);
      const list = m.get(key);
      if (list) list.push(s);
      else m.set(key, [s]);
    }
    return m;
  }, [visible]);

  const groups = useMemo(() => groupResources(resources), [resources]);
  const labels = useMemo(() => new Map(resources.map((r) => [r.id, r.label])), [resources]);
  const rows = useMemo(() => rowOrder(resources), [resources]);

  const draftRow = optimistic.draft ? (optimistic.draft.resourceId ?? OPEN_ROW) : null;

  // Keyboard state (T524). The roving tab stop is the last focused piece; without one it is the first in visual order.
  const order = useMemo(() => visualOrder(visible, resources, days), [visible, resources, days]);
  const [rovingKey, setRovingKey] = useState<string | null>(null);
  const tabPiece = order.find((p) => p.key === rovingKey) ?? order[0] ?? null;
  const tabKey = tabPiece?.key ?? null;
  const tabRowId = tabPiece?.rowId ?? null;
  const focusPiece = useCallback((key: string) => setRovingKey(key), []);

  // Focus is re-found by shift id after each render: a moved shift is a new element (its key includes the day).
  const focusRef = useRef<string | null>(null);
  const [, setFocusTick] = useState(0);
  const keepFocus = useCallback((id: string | null) => {
    focusRef.current = id;
    setFocusTick((t) => t + 1);
  }, []);
  useEffect(() => {
    const id = focusRef.current;
    if (id === null) return;
    focusRef.current = null;
    const el = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-shift]') ?? []).find(
      (e) => e.dataset.shift === id,
    );
    el?.focus();
  });

  // Live region (T524).
  const [announcement, setAnnouncement] = useState({ text: '', seq: 0 });
  const announce = useCallback((text: string) => setAnnouncement((a) => ({ text, seq: a.seq + 1 })), []);
  const helpId = useId();

  /**
   * Runs a plan through the optimistic path. The host outcome sets the live-region text. Never rejects: the
   * rollback is already done by the hooks, and the message is the Spanish one (raw errors are not shown or logged).
   * `keepFocusOn` (keyboard only) keeps focus on that shift, both after the optimistic render and after a rollback.
   */
  function submit(plan: Plan, keepFocusOn?: string): Promise<void> {
    let outcome: Promise<void>;
    let success: string;
    if (plan.type === 'create') {
      const placement = { resourceId: plan.resourceId, start: plan.start, end: plan.end };
      success = ES_PR.liveCreated(whenText(plan.start, plan.end, timezone));
      outcome = optimistic.create(placement, () => props.onCreate(placement));
    } else if (plan.type === 'move') {
      const placement = { resourceId: plan.resourceId, start: plan.start, end: plan.end };
      success = ES_PR.liveMoved(whenText(plan.start, plan.end, timezone), rowNameText(plan.resourceId, labels));
      outcome = optimistic.change(plan.id, placement, () => props.onMove({ id: plan.id, version: plan.version, ...placement }));
    } else {
      const placement = { resourceId: byId.get(plan.id)?.resourceId ?? null, start: plan.start, end: plan.end };
      success = ES_PR.liveResized(clockRangeText(plan.start, plan.end, timezone));
      outcome = optimistic.change(plan.id, placement, () =>
        props.onResize({ id: plan.id, version: plan.version, start: plan.start, end: plan.end }),
      );
    }
    if (keepFocusOn !== undefined) focusRef.current = keepFocusOn;
    return outcome.then(
      () => {
        announce(success);
        if (keepFocusOn !== undefined) keepFocus(keepFocusOn);
      },
      () => {
        announce(ES_PR.liveFailed);
        if (keepFocusOn !== undefined) keepFocus(keepFocusOn);
      },
    );
  }

  function removeShift(id: string) {
    const onDelete = props.onDelete;
    if (!onDelete) return;
    // Focus goes to the neighbouring shift (next, else previous) so the keyboard user does not fall back to the page.
    const ids = [...new Set(order.map((p) => p.id))];
    const at = ids.indexOf(id);
    const neighbour = ids[at + 1] ?? ids[at - 1] ?? null;
    focusRef.current = neighbour;
    removal.remove(id, () => onDelete(id)).then(
      () => announce(ES_PR.liveDeleted),
      () => {
        announce(ES_PR.liveFailed);
        keepFocus(id);
      },
    );
  }

  // Delete confirmation: keyboard Delete only opens it. Focus starts on "Cancelar" (the safe choice); Escape cancels.
  const [confirming, setConfirming] = useState<string | null>(null);
  const confirmShift = confirming !== null ? byId.get(confirming) : undefined;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmTitleId = useId();
  const confirmTextId = useId();
  useEffect(() => {
    if (confirming !== null) cancelRef.current?.focus();
  }, [confirming]);

  function cancelDelete() {
    const id = confirming;
    setConfirming(null);
    announce(ES_PR.liveDeleteCancelled);
    if (id !== null) keepFocus(id);
  }

  function confirmDelete() {
    const id = confirming;
    setConfirming(null);
    if (id !== null && !busy) removeShift(id);
  }

  function focusKey(key: string) {
    const el = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-key]') ?? []).find(
      (e) => e.dataset.key === key,
    );
    el?.focus();
  }

  function handleShiftKey(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    const cmd = commandOf(event);
    if (!cmd) return;
    const shift = byId.get(id);
    if (!shift) return;
    if (cmd.type === 'select') {
      // preventDefault stops the browser's own click on Enter, so onSelect runs once.
      event.preventDefault();
      onSelect(id);
      return;
    }
    if (cmd.type === 'jump') {
      event.preventDefault();
      const inRow = order.filter((p) => p.rowId === rowIdOf(shift));
      const target = cmd.to === 'first' ? inRow[0] : inRow[inRow.length - 1];
      if (target) focusKey(target.key);
      return;
    }
    const editable = !busy && !shift.readOnly;
    if (cmd.type === 'delete') {
      if (!editable || !props.onDelete) return;
      event.preventDefault();
      setConfirming(id);
      return;
    }
    // Arrow keys belong to the grid: they never scroll the page while a shift has focus, even when they do nothing.
    event.preventDefault();
    if (!editable) return;
    const plan = planKey(cmd, shift, { grid, rows });
    if (!plan) {
      announce(ES_PR.liveNoChange);
      return;
    }
    captureMotion();
    void submit(plan, id);
  }

  // Rows are memoised with stable callbacks. The latest handler is read through a ref, updated after each commit.
  const keyRef = useRef(handleShiftKey);
  useLayoutEffect(() => {
    keyRef.current = handleShiftKey;
  });
  const onShiftKey = useCallback((event: KeyboardEvent<HTMLButtonElement>, id: string) => keyRef.current(event, id), []);

  /**
   * Turns the finished drag into a plan. The release point, when known, gives the target row (measured now) and the
   * horizontal delta; dnd-kit's `over` and delta are only used without one, as they can lag one render behind.
   */
  function finishDrag(fallback?: DropFallback) {
    const active = drag.current;
    endDrag();
    if (!active || busy) return;
    const root = rootRef.current;
    const release = active.last;
    const dx = release ? release.x - active.start.x + scrollLeftOf(root) - active.scrollLeft : (fallback?.dx ?? 0);
    const { data } = active;
    let plan: Plan | null = null;
    if (data.kind === 'create') {
      const rect = active.rect.current.initial ?? createLayerRect(root, data.rowId);
      if (!rect) return;
      const from = clientX(active.activatorEvent) - rect.left;
      plan = planCreate(resourceOfRow(data.rowId), from, from + dx, rect.width, grid);
    } else {
      const shift = byId.get(data.shiftId);
      if (!shift) return;
      const width = trackWidth(root);
      if (data.kind === 'move') {
        const target = release && root ? rowAtPoint(root, release) : (fallback?.overId ?? null);
        if (target === null) return;
        plan = planMove(shift, resourceOfRow(target), dx, width, grid);
      } else {
        plan = planResize(shift, data.edge, dx, width, grid);
      }
    }
    if (plan) {
      captureMotion();
      void submit(plan);
    }
  }
  useLayoutEffect(() => {
    dropRef.current = finishDrag;
  });

  function handleDragEnd({ over, delta }: DragEndEvent) {
    // Normally the release listener already dropped it; this runs only when that listener never saw the release.
    if (!drag.current) return endDrag();
    finishDrag({ dx: delta.x, overId: over ? String(over.id) : null });
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={beginDrag}
      onDragEnd={handleDragEnd}
      onDragCancel={endDrag}
      accessibility={{
        announcements: {
          onDragStart: () => ES_PR.dragStart,
          onDragOver: () => ES_PR.dragOver,
          onDragEnd: () => ES_PR.dragEnd,
          onDragCancel: () => ES_PR.dragCancel,
        },
        screenReaderInstructions: { draggable: ES_PR.dragInstructions },
      }}
    >
      <div ref={wrapRef} className="msu-scheduler">
        <p id={helpId} className="msu-sr-only">
          {ES_PR.keysHelp}
        </p>
        <div role="status" aria-live="polite" className="msu-sr-only">
          {announcement.seq % 2 ? announcement.text + SR_PAD : announcement.text}
        </div>
        {confirmShift ? (
          <div
            role="alertdialog"
            aria-labelledby={confirmTitleId}
            aria-describedby={confirmTextId}
            className="msu-confirm"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                cancelDelete();
              }
            }}
          >
            <span id={confirmTitleId} className="msu-confirm-title">
              {ES_PR.confirmDeleteTitle}
            </span>
            <p id={confirmTextId} className="msu-confirm-text">
              {ES_PR.confirmDeleteText(
                `${confirmShift.label}, ${whenText(confirmShift.start, confirmShift.end, timezone)}, ${rowNameText(confirmShift.resourceId, labels)}`,
              )}
            </p>
            <button type="button" className="msu-confirm-yes" disabled={busy} onClick={confirmDelete}>
              {ES_PR.confirmDeleteYes}
            </button>
            <button type="button" ref={cancelRef} onClick={cancelDelete}>
              {ES_PR.confirmDeleteNo}
            </button>
          </div>
        ) : null}
        {/* T1307: the grid has a minimum width per clock hour (styles.css) and scrolls sideways in this box. */}
        <div className="msu-grid-scroll">
        <div
          ref={rootRef}
          role="grid"
          aria-label={ES_PR.scheduleLabel}
          aria-describedby={helpId}
          className="msu-grid"
          style={{ ['--msu-days' as string]: days.length, ['--msu-hours' as string]: dayEndHour - dayStartHour }}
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
            tabStopKey={tabRowId === OPEN_ROW ? tabKey : null}
            onShiftKey={onShiftKey}
            onShiftFocus={focusPiece}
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
                  tabStopKey={tabRowId === r.id ? tabKey : null}
                  onShiftKey={onShiftKey}
                  onShiftFocus={focusPiece}
                  notes={props.cellNotes?.[r.id]}
                  rowNote={props.rowNotes?.[r.id]}
                />
              ))}
            </div>
          ))}
        </div>
        </div>
      </div>
    </DndContext>
  );
}
