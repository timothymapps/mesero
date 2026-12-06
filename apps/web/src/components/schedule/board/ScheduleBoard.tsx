'use client';

// Owner schedule board (T501, T1203). Holds the week's shifts in local state, renders one of three views and calls
// the Server Actions:
//   - "Semana" (default): team-by-day week grid (scheduler-ui WeekGrid); cards and add buttons open the shift editor.
//   - "Vista por horas": the 24-hour timeline (scheduler-ui Scheduler) with its drag and keyboard interactions.
//   - below 768 px: the agenda, with the same cards and status pills.
// The view choice is remembered per browser (localStorage). On a failed timeline change the Spanish message shows in
// an alert AND the handler's promise rejects, so the widget rolls back. The server is the source of truth:
// successful results replace the local shift.
// Gig workers booked from the marketplace (T1300) are not staff, so they get their own "Gigs" rows (week grid) or
// group (timeline) for the weeks they have a shift; nothing new can be created or moved onto them.
// Availability (T1600): the week grid shades the days each person shared as available (with the hours as text on hover
// and focus), says "Sin disponibilidad compartida" for people who never shared, and marks shifts that conflict with
// availability, an approved day off or another commitment. Conflicts warn and never block; "Publicar semana" lists the
// draft shifts with conflicts first.
// Suggestions (T1601): the shift editor's "Sugeridos" ranks the active staff for the slot from the same week data plus
// the staff's worker profiles; one click assigns through the editor's save. "Sugerir semana" (T1602) plans the week's
// open shifts the same way, shows the preview (SuggestWeekDialog) and saves only the ticked rows as drafts.
import '@mesero/scheduler-ui/styles.css';
import {
  Agenda,
  filterByRole,
  MOBILE_QUERY,
  Scheduler,
  useMediaQuery,
  formatShortRange,
  WeekGrid,
  WEEK_STRINGS,
  type SchedulerResource,
  type SchedulerShift,
  type WeekStatus,
} from '@mesero/scheduler-ui';
import { horizonDateFromDay, SHIFT_STATUS_LABELS, type PositionDto, type ShiftDto, type StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { pillStatusForShift } from 'components/common/StatusPill';
import {
  cellNotes as buildCellNotes,
  conflictReasons as buildConflictReasons,
  positionLabel,
  toSchedulerResources,
  toSchedulerShift,
  type BoardAvailability,
  type MoveInput,
  type ResizeInput,
} from 'components/schedule/adapter';
import {
  addDays,
  formatDayLabel,
  formatTime,
  localClock,
  localDayKey,
  mondayOf,
  RESTAURANT_TZ,
  weekBounds,
  zonedMidnightIso,
} from 'components/schedule/gaps/zone';
import {
  cancelShift,
  copyPreviousWeek,
  createShift,
  moveShift,
  publishWeek,
  resizeShift,
  type CopyResult,
} from './actions';
import { suggestTimes, valuesFromShift, type EditorValues, type StaffProfile, type SuggestionData } from './editor';
import { dayTotals, defaultPositionId, deriveGroups, gigWorkers, resourceTotals, upsertShift } from './model';
import { PublishConflictsDialog, type PublishConflict } from './PublishConflictsDialog';
import type { ActionFailure, ActionResult } from './result';
import { ShiftEditor } from './ShiftEditor';
import { ScheduleToolbar, type ScheduleView } from './ScheduleToolbar';
import { SuggestWeekDialog } from './SuggestWeekDialog';
import { openWeekShifts, suggestWeek, type WeekSuggestionPlan, type WeekSuggestionRow } from './week-suggestions';

const copy = esPR.owner.schedule;
const availabilityCopy = copy.availability;
const CONFLICT_LABELS = {
  TIME_OFF: availabilityCopy.timeOff,
  OVERLAP: availabilityCopy.overlap,
  OUTSIDE_AVAILABILITY: availabilityCopy.outside,
} as const;
const NOTE_LABELS = {
  available: availabilityCopy.available,
  notAvailable: availabilityCopy.notAvailable,
  dayOff: availabilityCopy.dayOff,
  busy: availabilityCopy.busy,
};
const NO_AVAILABILITY: BoardAvailability = { people: null, timeOff: [] };
const NO_PROFILES: Readonly<Record<string, StaffProfile>> = {};
/** localStorage key of the remembered view. Only 'week' | 'hours' is ever stored; nothing personal. */
export const VIEW_STORAGE_KEY = 'mesero.schedule.view';

export interface ScheduleBoardProps {
  restaurantId: string;
  /** Monday of the week, 'YYYY-MM-DD'. */
  weekStart: string;
  initialShifts: ShiftDto[];
  staff: StaffDto[];
  /**
   * Shared availability and approved days off for the week (T1600; server/schedule/week-availability). Omitted: no
   * availability shown, only overlaps between this board's shifts are marked. `incomplete` adds a notice.
   */
  availability?: BoardAvailability & { incomplete?: boolean };
  /**
   * Staff worker profiles keyed by staffId (T1601; server/schedule/staff-profiles): positions and scheduling
   * preferences for the editor's "Sugeridos". Omitted or empty: suggestions rank without them.
   */
  profiles?: Readonly<Record<string, StaffProfile>>;
  /** Cubrir turnos, linked from "Sugeridos" for a gig. Defaults to /fill-gaps/{restaurantId}. */
  gigHref?: string;
  positions: PositionDto[];
  /** Where to create positions when there are none (the positions screen). Adds a link to the no-positions alert. */
  positionsHref?: string;
  /** Today in Puerto Rico, 'YYYY-MM-DD' (from the server, so both renders agree). Defaults to now. */
  today?: string;
  /** Path of this page without the query string (week links). Defaults to /schedule/{restaurantId}. */
  basePath?: string;
}

/** A drag-create on the timeline waits for the editor; its promise settles when the editor does. */
interface PendingDrag {
  resolve: () => void;
  reject: (error: Error) => void;
}

type EditorState =
  | { mode: 'create'; key: number; values: EditorValues; drag?: PendingDrag }
  | { mode: 'edit'; key: number; id: string };

/** Turns a failed result into the error the handler rejects with, after showing its message. */
function failureError(result: ActionFailure, show: (message: string) => void, apply: (dto: ShiftDto) => void): Error {
  show(result.message);
  if (result.shift) apply(result.shift);
  return new Error(result.message);
}

function readStoredView(): ScheduleView | null {
  try {
    const v = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return v === 'week' || v === 'hours' ? v : null;
  } catch {
    return null;
  }
}

export function ScheduleBoard({
  restaurantId,
  weekStart,
  initialShifts,
  staff,
  availability = NO_AVAILABILITY,
  profiles = NO_PROFILES,
  gigHref,
  positions,
  positionsHref,
  today: todayProp,
  basePath,
}: ScheduleBoardProps) {
  const [shifts, setShifts] = useState<ShiftDto[]>(initialShifts);
  const [alert, setAlert] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [report, setReport] = useState<CopyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<ScheduleView>('week');
  const [role, setRole] = useState<string | null>(null);
  const [publishReview, setPublishReview] = useState<PublishConflict[] | null>(null);
  const [weekPlan, setWeekPlan] = useState<WeekSuggestionPlan | null>(null);
  const mobile = useMediaQuery(MOBILE_QUERY);

  // The remembered view is read after mount, so the server markup (always "Semana") never depends on the browser.
  useEffect(() => {
    const stored = readStoredView();
    if (stored) setView(stored);
  }, []);
  const chooseView = (next: ScheduleView) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Storage may be blocked (private mode): the choice then lasts for this page only.
    }
  };

  const today = useMemo(() => todayProp ?? localDayKey(new Date()), [todayProp]);
  const days = useMemo(() => weekBounds(weekStart).days, [weekStart]);
  // Last day a shift may start on: 3 calendar months after today, Puerto Rico time (T1503).
  const horizonDate = useMemo(() => horizonDateFromDay(today), [today]);
  const editorMaxDate = days[days.length - 1]! <= horizonDate ? days[days.length - 1]! : horizonDate;
  const activeStaff = useMemo(() => staff.filter((s) => s.status === 'ACTIVE'), [staff]);
  const staffIds = useMemo(() => staff.map((s) => s.staffId), [staff]);
  const gigList = useMemo(() => gigWorkers(shifts, staffIds, days, copy.unknownStaff), [shifts, staffIds, days]);
  const gigIds = useMemo(() => new Set(gigList.map((g) => g.id)), [gigList]);
  const groups = useMemo(
    () => deriveGroups(shifts, [...staffIds, ...gigIds], copy.noPosition),
    [shifts, staffIds, gigIds],
  );
  const resources = useMemo(
    () =>
      toSchedulerResources(staff, positions)
        .map((r) => ({ ...r, group: groups.get(r.id) }))
        .sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '', 'es') || a.label.localeCompare(b.label, 'es')),
    [staff, positions, groups],
  );
  const gigs = useMemo<SchedulerResource[]>(
    () => gigList.map((g) => ({ id: g.id, label: g.label, group: groups.get(g.id) })),
    [gigList, groups],
  );
  const positionNames = useMemo(() => Object.fromEntries(positions.map((p) => [p.id, p.name])), [positions]);
  // "Sugeridos" (T1601) ranks from what the board already holds: no fetch per shift.
  const suggestionData = useMemo<SuggestionData>(
    () => ({ shifts, availability, profiles, weekStart }),
    [shifts, availability, profiles, weekStart],
  );
  const conflictReasons = useMemo(() => buildConflictReasons(shifts, availability, CONFLICT_LABELS), [shifts, availability]);
  const schedulerShifts = useMemo<SchedulerShift[]>(
    () => shifts.map((s) => toSchedulerShift(s, { positionNames, conflictReasons })),
    [shifts, positionNames, conflictReasons],
  );
  const activeIds = useMemo(() => activeStaff.map((s) => s.staffId), [activeStaff]);
  const notes = useMemo(() => {
    const bounds = days.map((day) => ({ day, startAt: zonedMidnightIso(day), endAt: zonedMidnightIso(addDays(day, 1)) }));
    return buildCellNotes(availability, activeIds, bounds, NOTE_LABELS, (a, b) => `${formatTime(a)}–${formatTime(b)}`);
  }, [availability, activeIds, days]);
  const rowNotes = useMemo(() => {
    const people = availability.people;
    if (!people) return {};
    return Object.fromEntries(
      activeIds.filter((id) => people[id]?.shared !== true).map((id) => [id, availabilityCopy.notShared] as const),
    );
  }, [availability, activeIds]);
  const byId = useMemo(() => new Map(shifts.map((s) => [s.id, s] as const)), [shifts]);
  const roles = useMemo(() => {
    const labels = new Set(positions.map((p) => positionLabel(p.code, p.name)));
    for (const g of groups.values()) if (g !== copy.noPosition) labels.add(g);
    return [...labels].sort((a, b) => a.localeCompare(b, 'es'));
  }, [positions, groups]);
  const filtered = useMemo(() => {
    const kept = filterByRole(resources, schedulerShifts, role);
    if (role === null) return kept;
    // People with no shift this week ("Sin puesto") stay under every role, so they can still be scheduled.
    const extra = resources.filter((r) => r.group === copy.noPosition && !kept.resources.includes(r));
    return { resources: [...kept.resources, ...extra], shifts: kept.shifts };
  }, [resources, schedulerShifts, role]);
  const filteredGigs = useMemo(() => filterByRole(gigs, schedulerShifts, role).resources, [gigs, schedulerShifts, role]);
  // Timeline and agenda take one list: gig workers go last, in their own "Gigs" group.
  const withGigs = useMemo(
    () => [...filtered.resources, ...filteredGigs.map((g) => ({ ...g, group: WEEK_STRINGS.gigs }))],
    [filtered.resources, filteredGigs],
  );
  const totalsByDay = useMemo(() => dayTotals(shifts, days), [shifts, days]);
  const totalsByPerson = useMemo(() => resourceTotals(shifts), [shifts]);
  // "Sugerir semana" is offered when the week has an open shift (T1602).
  const openShifts = useMemo(() => openWeekShifts(shifts, days), [shifts, days]);

  const statusOf = (s: SchedulerShift): WeekStatus | null => {
    const dto = byId.get(s.id);
    if (!dto) return null;
    const pill = pillStatusForShift(dto.status, dto.staffId !== null);
    return pill
      ? { kind: pill, label: esPR.common.shiftStatus[pill] }
      : { kind: 'neutral', label: SHIFT_STATUS_LABELS[dto.status] };
  };

  const applyShifts = (list: readonly ShiftDto[]) => setShifts((prev) => list.reduce(upsertShift, prev));
  const applyShift = (dto: ShiftDto) => applyShifts([dto]);
  const fail = (result: ActionFailure) => failureError(result, setAlert, applyShift);
  const clearMessages = () => {
    setAlert(null);
    setStatus(null);
  };

  /** Default position for a new shift: the filtered role's, else what the person usually works, else the first. */
  const positionFor = (resourceId: string | null) =>
    (role ? positions.find((p) => positionLabel(p.code, p.name) === role)?.id : undefined) ??
    (resourceId ? defaultPositionId(shifts, resourceId) : null) ??
    positions[0]?.id ??
    '';

  /** Week view add button, the toolbar's "Nuevo turno": opens the editor prefilled for that person and day. */
  const openCreate = (input: { resourceId: string | null; date: string }) => {
    clearMessages();
    if (positions.length === 0) {
      setAlert(copy.noPositions);
      return;
    }
    setEditorError(null);
    const times = suggestTimes(shifts, input.resourceId);
    setEditor({
      mode: 'create',
      key: Date.now(),
      values: { date: input.date, ...times, positionId: positionFor(input.resourceId), resourceId: input.resourceId },
    });
  };

  const openEdit = (id: string) => {
    setSelectedId(id);
    setEditorError(null);
    setEditor({ mode: 'edit', key: Date.now(), id });
  };

  const closeEditor = () => {
    if (editor?.mode === 'create') editor.drag?.reject(new Error('create discarded'));
    setEditor(null);
    setEditorError(null);
  };

  // ---- Timeline handlers (contract unchanged: reject so the widget rolls back) ----

  const handleMove = async (input: MoveInput) => {
    clearMessages();
    if (input.resourceId !== null && gigIds.has(input.resourceId) && byId.get(input.id)?.staffId !== input.resourceId) {
      setAlert(copy.gigLocked);
      throw new Error(copy.gigLocked);
    }
    const result = await moveShift({ restaurantId, ...input });
    if (!result.ok) throw fail(result);
    applyShift(result.data);
  };

  const handleResize = async (input: ResizeInput) => {
    clearMessages();
    const result = await resizeShift({ restaurantId, ...input });
    if (!result.ok) throw fail(result);
    applyShift(result.data);
  };

  const handleCancel = async (id: string) => {
    clearMessages();
    const result = await cancelShift({ restaurantId, id });
    if (!result.ok) throw fail(result);
    applyShift(result.data);
    setStatus(copy.cancelled);
  };

  // A drag-create needs a position, so the widget's promise waits for the editor to finish.
  const handleCreate = (input: { resourceId: string | null; start: string; end: string }) =>
    new Promise<void>((resolve, reject) => {
      if (positions.length === 0) {
        setAlert(copy.noPositions);
        reject(new Error(copy.noPositions));
        return;
      }
      if (input.resourceId !== null && gigIds.has(input.resourceId)) {
        setAlert(copy.gigLocked);
        reject(new Error(copy.gigLocked));
        return;
      }
      clearMessages();
      setEditorError(null);
      setEditor({
        mode: 'create',
        key: Date.now(),
        values: {
          date: localDayKey(input.start),
          start: localClock(input.start),
          end: localClock(input.end),
          positionId: positionFor(input.resourceId),
          resourceId: input.resourceId,
        },
        drag: { resolve, reject },
      });
    });

  // ---- Editor ----

  const submitEditor = async (values: EditorValues, range: { start: string; end: string }) => {
    if (!editor) return;
    setSaving(true);
    setEditorError(null);
    try {
      if (editor.mode === 'create') {
        const result = await createShift({ restaurantId, resourceId: values.resourceId, positionId: values.positionId, ...range });
        if (!result.ok) {
          if (editor.drag) {
            // Timeline: the dragged draft goes away and the message shows on the page, as before T1203.
            setEditor(null);
            setAlert(result.message);
            editor.drag.reject(new Error(result.message));
          } else {
            setEditorError(result.message);
          }
          return;
        }
        applyShift(result.data);
        setEditor(null);
        editor.drag?.resolve();
        setSelectedId(result.data.id);
        setStatus(copy.created);
        return;
      }
      const current = byId.get(editor.id);
      if (!current) return;
      const result = await moveShift({
        restaurantId,
        id: current.id,
        version: current.version,
        resourceId: values.resourceId,
        positionId: values.positionId,
        ...range,
      });
      if (!result.ok) {
        if (result.shift) applyShift(result.shift);
        setEditorError(result.message);
        return;
      }
      applyShift(result.data);
      setEditor(null);
      setStatus(copy.saved);
    } finally {
      setSaving(false);
    }
  };

  const cancelFromEditor = async (id: string) => {
    setSaving(true);
    setEditorError(null);
    const result = await cancelShift({ restaurantId, id });
    setSaving(false);
    if (!result.ok) {
      if (result.shift) applyShift(result.shift);
      setEditorError(result.message);
      return;
    }
    applyShift(result.data);
    setEditor(null);
    setStatus(copy.cancelled);
  };

  // ---- Week actions ----

  const runBulk = async <T,>(call: () => Promise<ActionResult<T>>, onOk: (data: T) => void) => {
    clearMessages();
    setReport(null);
    setBusy(true);
    const result = await call();
    setBusy(false);
    if (!result.ok) {
      setAlert(result.message);
      return;
    }
    onOk(result.data);
  };

  const publishNow = () => {
    setPublishReview(null);
    return runBulk(
      () => publishWeek(restaurantId, weekStart),
      (data) => {
        applyShifts(data.published);
        setStatus(copy.published);
      },
    );
  };

  /** "Publicar semana": the draft shifts of the week with a conflict are listed first; none → publish right away. */
  const handlePublish = () => {
    const names = new Map(staff.map((s) => [s.staffId, s.displayName] as const));
    const week = new Set(days);
    const review = shifts
      .filter((s) => s.status === 'DRAFT' && conflictReasons[s.id] && week.has(localDayKey(s.startAt)))
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
      .map(
        (s): PublishConflict => ({
          id: s.id,
          who: (s.staffId && names.get(s.staffId)) || s.staffName || copy.unknownStaff,
          day: formatDayLabel(localDayKey(s.startAt)),
          time: formatShortRange(s.startAt, s.endAt, RESTAURANT_TZ),
          reason: conflictReasons[s.id]!,
        }),
      );
    if (review.length > 0) {
      clearMessages();
      setPublishReview(review);
      return;
    }
    void publishNow();
  };

  const handleCopy = () =>
    runBulk(
      () => copyPreviousWeek(restaurantId, weekStart),
      (data) => {
        applyShifts(data.shifts);
        setReport(data);
        setStatus(copy.copyDone);
      },
    );

  // ---- "Sugerir semana" (T1602) ----
  // The preview is planned from the board's data on click. Nothing is saved until "Aplicar", which saves only the rows
  // the owner ticked, one moveShift each (the editor's save path: a person is assigned, the shift stays a draft).

  const handleSuggest = () => {
    clearMessages();
    setWeekPlan(suggestWeek({ shifts, staff, positions, data: suggestionData, days, horizonDate }));
  };

  const applySuggestions = async (rows: readonly WeekSuggestionRow[]) => {
    setWeekPlan(null);
    clearMessages();
    setBusy(true);
    let applied = 0;
    const failures: string[] = [];
    for (const row of rows) {
      const result = await moveShift({
        restaurantId,
        id: row.shiftId,
        version: row.version,
        resourceId: row.staffId,
        start: row.startAt,
        end: row.endAt,
      });
      if (result.ok) {
        applyShift(result.data);
        applied++;
      } else {
        if (result.shift) applyShift(result.shift);
        failures.push(result.message);
      }
    }
    setBusy(false);
    if (applied > 0) setStatus(copy.suggestWeek.applied(applied));
    if (failures.length > 0) setAlert(`${copy.suggestWeek.failed(failures.length)} ${failures[0]}`);
  };

  const editing = editor?.mode === 'edit' ? byId.get(editor.id) : undefined;
  const editorInitial: EditorValues | null =
    editor?.mode === 'create' ? editor.values : editing ? valuesFromShift(editing) : null;
  const newShiftDate = days.includes(today) ? today : weekStart;

  return (
    // data-page-width: the app shell lets this page use the full content width (T1307).
    <section className="flex min-w-0 flex-col gap-4" data-page-width="full">
      <ScheduleToolbar
        basePath={basePath ?? `/schedule/${restaurantId}`}
        weekStart={weekStart}
        currentWeekStart={mondayOf(today)}
        horizonDate={horizonDate}
        roles={roles}
        role={role}
        onRole={setRole}
        view={view}
        onView={chooseView}
        showViewToggle={!mobile}
        busy={busy}
        onNew={() => openCreate({ resourceId: null, date: newShiftDate })}
        onPublish={handlePublish}
        onCopy={() => void handleCopy()}
        suggestDisabled={openShifts.length === 0}
        onSuggest={handleSuggest}
      />

      {alert ? (
        <p role="alert" className="rounded-control border border-destructive bg-status-cancelled px-4 py-3 text-sm text-status-cancelled-foreground">
          {alert}
          {alert === copy.noPositions && positionsHref ? (
            <>
              {' '}
              <Link href={positionsHref} className="font-semibold underline">
                {copy.createPositions}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {availability.incomplete ? <p className="text-sm text-muted-foreground">{availabilityCopy.loadFailed}</p> : null}
      <div role="status" className="text-sm text-muted-foreground">
        {status}
        {report ? (
          <ul className="mt-1 list-disc pl-5">
            <li>
              {copy.copyCreated}: {report.created}
            </li>
            <li>
              {copy.copyOpened}: {report.openedBecauseBusy}
            </li>
            <li>
              {copy.copyFailed}: {report.failed}
            </li>
            {report.skippedPast > 0 ? (
              <li>
                {copy.copySkippedPast}: {report.skippedPast}
              </li>
            ) : null}
            {report.skippedBeyondHorizon > 0 ? (
              <li>
                {copy.copySkippedBeyondHorizon}: {report.skippedBeyondHorizon}
              </li>
            ) : null}
            {report.truncated ? <li>{copy.copyTruncated}</li> : null}
          </ul>
        ) : null}
      </div>

      <div className="min-w-0">
        {mobile ? (
          <Agenda
            timezone={RESTAURANT_TZ}
            view="week"
            date={weekStart}
            resources={withGigs}
            shifts={filtered.shifts}
            dayStartHour={6}
            dayEndHour={26}
            busy={busy}
            dayTotals={totalsByDay}
            statusOf={statusOf}
            selectedId={selectedId}
            cellNotes={notes}
            rowNotes={rowNotes}
            onCreate={handleCreate}
            onMove={handleMove}
            onResize={handleResize}
            onSelect={openEdit}
            locale="es-PR"
          />
        ) : view === 'week' ? (
          <WeekGrid
            timezone={RESTAURANT_TZ}
            date={weekStart}
            today={today}
            resources={filtered.resources}
            gigs={filteredGigs}
            shifts={filtered.shifts}
            statusOf={statusOf}
            selectedId={selectedId}
            busy={busy}
            dayTotals={totalsByDay}
            resourceTotals={totalsByPerson}
            cellNotes={notes}
            rowNotes={rowNotes}
            onSelect={openEdit}
            onCreate={openCreate}
          />
        ) : (
          <Scheduler
            timezone={RESTAURANT_TZ}
            view="week"
            date={weekStart}
            resources={withGigs}
            shifts={filtered.shifts}
            snapMinutes={15}
            dayStartHour={6}
            dayEndHour={26}
            busy={busy}
            dayTotals={totalsByDay}
            resourceTotals={totalsByPerson}
            cellNotes={notes}
            rowNotes={rowNotes}
            onCreate={handleCreate}
            onMove={handleMove}
            onResize={handleResize}
            onSelect={openEdit}
            onDelete={handleCancel}
            locale="es-PR"
          />
        )}
      </div>

      {publishReview ? (
        <PublishConflictsDialog
          conflicts={publishReview}
          busy={busy}
          onPublish={() => void publishNow()}
          onClose={() => setPublishReview(null)}
        />
      ) : null}

      {weekPlan ? (
        <SuggestWeekDialog
          rows={weekPlan.rows}
          unfilled={weekPlan.unfilled}
          beyondHorizon={weekPlan.beyondHorizon}
          busy={busy}
          onApply={(rows) => void applySuggestions(rows)}
          onClose={() => setWeekPlan(null)}
        />
      ) : null}

      {editor && editorInitial ? (
        <ShiftEditor
          key={editor.key}
          shift={editing}
          initial={editorInitial}
          positions={positions}
          staff={activeStaff}
          minDate={days[0]!}
          maxDate={editorMaxDate}
          busy={busy || saving}
          error={editorError}
          onSubmit={(values, range) => void submitEditor(values, range)}
          onCancelShift={editing ? () => void cancelFromEditor(editing.id) : undefined}
          onClose={closeEditor}
          suggestions={suggestionData}
          gigHref={gigHref ?? `/fill-gaps/${restaurantId}`}
        />
      ) : null}
    </section>
  );
}
