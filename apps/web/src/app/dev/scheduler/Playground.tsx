'use client';

// Dev-only playground for the scheduler widget. No server or client calls: every handler changes local state
// on success and throws (so the widget rolls back) when "Forzar 409" is checked.
import '@mesero/scheduler-ui/styles.css';
import { ResponsiveScheduler } from '@mesero/scheduler-ui';
import type { PositionDto, ShiftDto } from '@mesero/contracts';
import { useMemo, useRef, useState } from 'react';
import {
  createToBody,
  moveFollowUp,
  moveToPatch,
  resizeToPatch,
  toSchedulerResources,
  toSchedulerShift,
  type MoveStep,
} from '../../../components/schedule/adapter';
import { FIXTURES, PLAYGROUND_ANCHOR, PLAYGROUND_TZ } from './fixtures';

const CONFLICT_MESSAGE = 'Conflicto de versión (409): el cambio se revirtió. Revisa el horario.';
// POSITION_CODES starts with SERVER, so the first fixture position is the server position.
const SERVER_POSITION = FIXTURES.positions[0] as PositionDto;

const RESOURCES = toSchedulerResources(FIXTURES.staff, FIXTURES.positions);

function nameOf(staffId: string | null): string | null {
  if (staffId === null) return null;
  return FIXTURES.staff.find((s) => s.staffId === staffId)?.displayName ?? null;
}

/** Applies one successful request to a local copy of the shift, bumping its version as the server would. */
function applyStep(dto: ShiftDto, step: MoveStep): ShiftDto {
  switch (step.kind) {
    case 'patch':
      return { ...dto, startAt: step.body.startAt, endAt: step.body.endAt, version: dto.version + 1 };
    case 'assign':
      return {
        ...dto,
        staffId: step.body.staffId,
        userId: null,
        staffName: nameOf(step.body.staffId),
        status: dto.status === 'PUBLISHED' ? 'ASSIGNED' : dto.status,
        version: dto.version + 1,
      };
    case 'unassign':
      return {
        ...dto,
        staffId: null,
        userId: null,
        staffName: null,
        status: dto.status === 'ASSIGNED' ? 'PUBLISHED' : dto.status,
        version: dto.version + 1,
      };
  }
}

export function Playground() {
  const [shifts, setShifts] = useState<ShiftDto[]>(FIXTURES.shifts);
  const [view, setView] = useState<'day' | 'week'>('week');
  const [snap, setSnap] = useState<15 | 30>(15);
  const [force409, setForce409] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const nextId = useRef(1);

  const schedulerShifts = useMemo(
    () => shifts.map((s) => toSchedulerShift(s, { conflictReasons: FIXTURES.conflictReasons })),
    [shifts],
  );

  const find = (id: string): ShiftDto => {
    const found = shifts.find((s) => s.id === id);
    if (!found) throw new Error(`turno no encontrado: ${id}`);
    return found;
  };

  /** Simulated server rejection. The widget rolls back when the handler's promise rejects. */
  const rejectIfForced = () => {
    if (!force409) return;
    setMessage(CONFLICT_MESSAGE);
    throw new Error('forced 409');
  };

  const commit = (id: string, change: (dto: ShiftDto) => ShiftDto) => {
    setShifts((prev) => prev.map((s) => (s.id === id ? change(s) : s)));
    setMessage(null);
  };

  return (
    <main className="space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Horario de turnos (solo desarrollo)</h1>
        <p className="text-sm text-gray-600">
          Zona {PLAYGROUND_TZ} · ancla {PLAYGROUND_ANCHOR} · {RESOURCES.length} personas · {shifts.length} turnos
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div role="group" aria-label="Vista" className="flex gap-1">
          <button
            type="button"
            aria-pressed={view === 'day'}
            onClick={() => setView('day')}
            className="rounded border px-3 py-1"
          >
            Día
          </button>
          <button
            type="button"
            aria-pressed={view === 'week'}
            onClick={() => setView('week')}
            className="rounded border px-3 py-1"
          >
            Semana
          </button>
        </div>

        <div role="group" aria-label="Ajuste de tiempo" className="flex gap-1">
          <button
            type="button"
            aria-pressed={snap === 15}
            onClick={() => setSnap(15)}
            className="rounded border px-3 py-1"
          >
            Ajuste 15 min
          </button>
          <button
            type="button"
            aria-pressed={snap === 30}
            onClick={() => setSnap(30)}
            className="rounded border px-3 py-1"
          >
            Ajuste 30 min
          </button>
        </div>

        <label className="flex items-center gap-2">
          <input type="checkbox" checked={force409} onChange={(e) => setForce409(e.target.checked)} />
          Forzar 409 (los cambios se rechazan)
        </label>
      </div>

      <p role="status" className="min-h-5 text-sm">
        {message ? <span className="font-semibold text-red-700">{message}</span> : null}
        {!message && selected ? `Seleccionado: ${selected}` : null}
      </p>

      <ResponsiveScheduler
        timezone={PLAYGROUND_TZ}
        view={view}
        date={PLAYGROUND_ANCHOR}
        resources={RESOURCES}
        shifts={schedulerShifts}
        snapMinutes={snap}
        dayStartHour={6}
        dayEndHour={26}
        onSelect={setSelected}
        onCreate={async (input) => {
          rejectIfForced();
          const body = createToBody(input, { restaurantId: FIXTURES.restaurantId, positionId: SERVER_POSITION.id });
          nextId.current += 1;
          const dto: ShiftDto = {
            id: `dev-${nextId.current}`,
            restaurantId: body.restaurantId,
            staffId: body.staffId ?? null,
            userId: null,
            staffName: nameOf(body.staffId ?? null),
            positionId: body.positionId,
            positionCode: SERVER_POSITION.code,
            startAt: body.startAt,
            endAt: body.endAt,
            status: body.staffId ? 'ASSIGNED' : 'PUBLISHED',
            source: body.source,
            hourlyRateCents: null,
            note: null,
            version: 1,
          };
          setShifts((prev) => [...prev, dto]);
          setMessage(null);
        }}
        onMove={async (input) => {
          const current = find(input.id);
          const plan = moveToPatch(input, current);
          if (!plan) return;
          rejectIfForced();
          const steps: MoveStep[] =
            plan.kind === 'reassign-and-move' ? [plan.steps[0], moveFollowUp(plan, current.version + 1)] : [plan];
          commit(input.id, (dto) => steps.reduce(applyStep, dto));
        }}
        onResize={async (input) => {
          find(input.id);
          const patch = resizeToPatch(input);
          rejectIfForced();
          commit(input.id, (dto) => applyStep(dto, { kind: 'patch', body: patch }));
        }}
        onDelete={async (id) => {
          rejectIfForced();
          setShifts((prev) => prev.filter((s) => s.id !== id));
          setMessage(null);
        }}
      />
    </main>
  );
}
