'use client';

// Owner schedule board (T501). Holds the week's shifts in local state, renders the scheduler widget and calls the
// Server Actions. On a failed change it shows the Spanish message in an alert AND rejects the handler's promise, so
// the widget rolls back. The server is the source of truth: successful results replace the local shift.
import '@mesero/scheduler-ui/styles.css';
import { ResponsiveScheduler, type SchedulerShift } from '@mesero/scheduler-ui';
import { POSITION_LABELS, SHIFT_STATUS_LABELS, type PositionDto, type ShiftDto, type StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toSchedulerResources, toSchedulerShift, type MoveInput, type ResizeInput } from 'components/schedule/adapter';
import { formatTime, RESTAURANT_TZ, weekBounds } from 'components/schedule/gaps/zone';
import {
  cancelShift,
  copyPreviousWeek,
  createShift,
  moveShift,
  publishWeek,
  resizeShift,
  type CopyResult,
} from './actions';
import { dayTotals, defaultPositionId, deriveGroups, resourceTotals, upsertShift } from './model';
import type { ActionFailure, ActionResult } from './result';

const copy = esPR.owner.schedule;

export interface ScheduleBoardProps {
  restaurantId: string;
  /** Monday of the week, 'YYYY-MM-DD'. */
  weekStart: string;
  initialShifts: ShiftDto[];
  staff: StaffDto[];
  positions: PositionDto[];
  /** Where to create positions when there are none (the positions screen). Adds a link to the no-positions alert. */
  positionsHref?: string;
}

interface PendingCreate {
  id: number;
  resourceId: string | null;
  start: string;
  end: string;
  defaultPositionId: string;
  resolve: () => void;
  reject: (error: Error) => void;
}

/** Turns a failed result into the error the handler rejects with, after showing its message. */
function failureError(result: ActionFailure, show: (message: string) => void, apply: (dto: ShiftDto) => void): Error {
  show(result.message);
  if (result.shift) apply(result.shift);
  return new Error(result.message);
}

export function ScheduleBoard({ restaurantId, weekStart, initialShifts, staff, positions, positionsHref }: ScheduleBoardProps) {
  const [shifts, setShifts] = useState<ShiftDto[]>(initialShifts);
  const [alert, setAlert] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [report, setReport] = useState<CopyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingCreate | null>(null);

  const days = useMemo(() => weekBounds(weekStart).days, [weekStart]);
  const staffIds = useMemo(() => staff.map((s) => s.staffId), [staff]);
  const groups = useMemo(() => deriveGroups(shifts, staffIds, copy.noPosition), [shifts, staffIds]);
  const resources = useMemo(
    () =>
      toSchedulerResources(staff, positions)
        .map((r) => ({ ...r, group: groups.get(r.id) }))
        .sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '', 'es') || a.label.localeCompare(b.label, 'es')),
    [staff, positions, groups],
  );
  const schedulerShifts = useMemo<SchedulerShift[]>(() => shifts.map((s) => toSchedulerShift(s)), [shifts]);
  const totalsByDay = useMemo(() => dayTotals(shifts, days), [shifts, days]);
  const totalsByPerson = useMemo(() => resourceTotals(shifts), [shifts]);
  const selected = shifts.find((s) => s.id === selectedId) ?? null;

  const applyShifts = (list: readonly ShiftDto[]) => setShifts((prev) => list.reduce(upsertShift, prev));
  const applyShift = (dto: ShiftDto) => applyShifts([dto]);
  const fail = (result: ActionFailure) => failureError(result, setAlert, applyShift);

  const handleMove = async (input: MoveInput) => {
    setAlert(null);
    setStatus(null);
    const result = await moveShift({ restaurantId, ...input });
    if (!result.ok) throw fail(result);
    applyShift(result.data);
  };

  const handleResize = async (input: ResizeInput) => {
    setAlert(null);
    setStatus(null);
    const result = await resizeShift({ restaurantId, ...input });
    if (!result.ok) throw fail(result);
    applyShift(result.data);
  };

  const handleCancel = async (id: string) => {
    setAlert(null);
    setStatus(null);
    const result = await cancelShift({ restaurantId, id });
    if (!result.ok) throw fail(result);
    applyShift(result.data);
    setStatus(copy.cancelled);
  };

  // Creating needs a position, so the widget's promise waits for the position dialog to finish.
  const handleCreate = (input: { resourceId: string | null; start: string; end: string }) =>
    new Promise<void>((resolve, reject) => {
      if (positions.length === 0) {
        setAlert(copy.noPositions);
        reject(new Error(copy.noPositions));
        return;
      }
      setAlert(null);
      setStatus(null);
      const suggested = input.resourceId ? defaultPositionId(shifts, input.resourceId) : null;
      setPending({
        id: Date.now(),
        resourceId: input.resourceId,
        start: input.start,
        end: input.end,
        defaultPositionId: suggested ?? positions[0]?.id ?? '',
        resolve,
        reject,
      });
    });

  const confirmCreate = async (request: PendingCreate, positionId: string) => {
    setPending(null);
    const result = await createShift({
      restaurantId,
      resourceId: request.resourceId,
      positionId,
      start: request.start,
      end: request.end,
    });
    if (!result.ok) {
      setAlert(result.message);
      request.reject(new Error(result.message));
      return;
    }
    applyShift(result.data);
    request.resolve();
  };

  const discardCreate = (request: PendingCreate) => {
    setPending(null);
    request.reject(new Error('create discarded'));
  };

  const runBulk = async <T,>(call: () => Promise<ActionResult<T>>, onOk: (data: T) => void) => {
    setAlert(null);
    setStatus(null);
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

  const handlePublish = () =>
    runBulk(
      () => publishWeek(restaurantId, weekStart),
      (data) => {
        applyShifts(data.published);
        setStatus(copy.published);
      },
    );

  const handleCopy = () =>
    runBulk(
      () => copyPreviousWeek(restaurantId, weekStart),
      (data) => {
        applyShifts(data.shifts);
        setReport(data);
        setStatus(copy.copyDone);
      },
    );

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handlePublish()}
          disabled={busy}
          className="rounded-md bg-gray-900 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
        >
          {busy ? copy.publishing : copy.publishWeek}
        </button>
        <button
          type="button"
          onClick={() => void handleCopy()}
          disabled={busy}
          className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50"
        >
          {busy ? copy.copying : copy.copyPreviousWeek}
        </button>
      </div>

      {alert ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {alert}
          {alert === copy.noPositions && positionsHref ? (
            <>
              {' '}
              <Link href={positionsHref} className="font-medium underline">
                {esPR.owner.schedule.createPositions}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      <div role="status" className="text-sm text-gray-700">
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
            {report.truncated ? <li>{copy.copyTruncated}</li> : null}
          </ul>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
        <div className="min-w-0">
          <ResponsiveScheduler
            timezone={RESTAURANT_TZ}
            view="week"
            date={weekStart}
            resources={resources}
            shifts={schedulerShifts}
            snapMinutes={15}
            dayStartHour={6}
            dayEndHour={26}
            busy={busy}
            dayTotals={totalsByDay}
            resourceTotals={totalsByPerson}
            onCreate={handleCreate}
            onMove={handleMove}
            onResize={handleResize}
            onSelect={setSelectedId}
            onDelete={handleCancel}
            locale="es-PR"
          />
        </div>

        {selected ? (
          <aside aria-labelledby="shift-details-title" className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4 text-sm">
            <h2 id="shift-details-title" className="font-semibold text-gray-900">
              {copy.detailsTitle}
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-gray-600">{copy.positionLabel}</dt>
              <dd className="text-gray-900">{POSITION_LABELS[selected.positionCode]}</dd>
              <dt className="text-gray-600">{copy.staffColumn}</dt>
              <dd className="text-gray-900">{selected.staffName ?? copy.openShift}</dd>
              <dt className="text-gray-600">{copy.timeLabel}</dt>
              <dd className="text-gray-900">
                {formatTime(selected.startAt)} – {formatTime(selected.endAt)}
              </dd>
              <dt className="text-gray-600">{copy.statusLabel}</dt>
              <dd className="text-gray-900">{SHIFT_STATUS_LABELS[selected.status]}</dd>
            </dl>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={selected.status === 'CANCELLED' || busy}
                onClick={() => void handleCancel(selected.id).catch(() => undefined)}
                className="rounded-md border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                {copy.cancelShift}
              </button>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50"
              >
                {copy.closeDetails}
              </button>
            </div>
          </aside>
        ) : null}
      </div>

      {pending ? (
        <PositionDialog
          key={pending.id}
          positions={positions}
          initialPositionId={pending.defaultPositionId}
          onConfirm={(positionId) => void confirmCreate(pending, positionId)}
          onDiscard={() => discardCreate(pending)}
        />
      ) : null}
    </section>
  );
}

interface PositionDialogProps {
  positions: readonly PositionDto[];
  initialPositionId: string;
  onConfirm: (positionId: string) => void;
  onDiscard: () => void;
}

function PositionDialog({ positions, initialPositionId, onConfirm, onDiscard }: PositionDialogProps) {
  const [positionId, setPositionId] = useState(initialPositionId);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="position-dialog-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm(positionId);
        }}
        className="flex w-full max-w-sm flex-col gap-4 rounded-lg bg-white p-6 shadow-lg"
      >
        <h2 id="position-dialog-title" className="text-lg font-semibold text-gray-900">
          {copy.positionDialogTitle}
        </h2>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {copy.positionLabel}
          <select
            value={positionId}
            onChange={(event) => setPositionId(event.target.value)}
            className="rounded-md border border-gray-300 px-3 py-2 text-gray-900"
          >
            {positions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onDiscard} className="rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900">
            {copy.discardCreate}
          </button>
          <button type="submit" className="rounded-md bg-gray-900 px-3 py-2 text-sm font-medium text-white">
            {copy.createShift}
          </button>
        </div>
      </form>
    </div>
  );
}
