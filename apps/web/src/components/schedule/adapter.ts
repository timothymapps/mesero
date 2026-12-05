// Adapter between the Workforce API DTOs and the scheduler-ui props contract (docs/plan/scheduler.md).
// Pure: no React, no fetch. Forward direction builds SchedulerResource / SchedulerShift from DTOs; reverse
// direction turns the widget's handler inputs into request bodies that match the contracts' Workforce schemas.
import { POSITION_LABELS, type CreateShiftBody, type PositionDto, type ShiftDto, type StaffDto } from '@mesero/contracts';
import type { SchedulerResource, SchedulerShift, SchedulerTone } from '@mesero/scheduler-ui';

// ---------------------------------------------------------------------------------------------------------------
// Forward: DTO -> widget props
// ---------------------------------------------------------------------------------------------------------------

/**
 * One row per ACTIVE staff member, in input order. `id` is the staffId (never the userId: the server addresses
 * shifts by staffId). StaffDto carries no position, so `group` is always undefined; `positions` is accepted for
 * the planned signature and reserved for a later DTO that carries a primary position.
 */
export function toSchedulerResources(staff: StaffDto[], _positions?: PositionDto[]): SchedulerResource[] {
  return staff
    .filter((s) => s.status === 'ACTIVE')
    .map((s) => ({ id: s.staffId, label: s.displayName, group: undefined }));
}

/**
 * Tone precedence, first match wins (documented in adapter.test.ts):
 *   1. CANCELLED                 -> 'cancelled'
 *   2. conflict reason supplied  -> 'conflict'
 *   3. staffId null (open shift) -> 'open'
 *   4. source GIG                -> 'gig'
 *   5. status DRAFT              -> 'draft'
 *   6. otherwise                 -> 'default'
 */
export function shiftTone(s: ShiftDto, conflictReason?: string): SchedulerTone {
  if (s.status === 'CANCELLED') return 'cancelled';
  if (conflictReason) return 'conflict';
  if (s.staffId === null) return 'open';
  if (s.source === 'GIG') return 'gig';
  if (s.status === 'DRAFT') return 'draft';
  return 'default';
}

export interface ToSchedulerShiftOptions {
  /** Host-supplied reasons, keyed by shift id. A reason makes the shift a 'conflict' and is kept in meta. */
  conflictReasons?: Record<string, string>;
  /**
   * The restaurant's position names, keyed by positionId. A custom position (code OTHER, e.g. "Barista") shows its
   * own name; standard positions keep their code label, which the role filter and the row groups also use.
   */
  positionNames?: Readonly<Record<string, string>>;
}

/** The label a position shows on the board: a custom position's own name, else the standard code label (T1401). */
export function positionLabel(code: ShiftDto['positionCode'], name: string | undefined): string {
  return code === 'OTHER' && name ? name : POSITION_LABELS[code];
}

export function toSchedulerShift(s: ShiftDto, opts: ToSchedulerShiftOptions = {}): SchedulerShift {
  const reason = opts.conflictReasons?.[s.id];
  const meta: Record<string, unknown> = {
    positionId: s.positionId,
    positionCode: s.positionCode,
    status: s.status,
    source: s.source,
  };
  if (reason) meta.conflictReason = reason;
  return {
    id: s.id,
    resourceId: s.staffId,
    start: s.startAt,
    end: s.endAt,
    label: positionLabel(s.positionCode, opts.positionNames?.[s.positionId]),
    tone: shiftTone(s, reason),
    readOnly: s.status === 'CANCELLED',
    version: s.version,
    meta,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Availability, time off and conflicts (T1600)
// ---------------------------------------------------------------------------------------------------------------

export interface TimeSpan {
  startAt: string;
  endAt: string;
}

/**
 * What one staff member shared with this restaurant for the visible week (Calendar POST /availability/team).
 * `shared: false` → never shared: no windows, no busy time, and no availability conflicts.
 * `busy` is time taken elsewhere (another restaurant, a gig, an imported calendar), with no name or kind.
 */
export interface StaffAvailability {
  shared: boolean;
  windows: readonly TimeSpan[];
  busy: readonly TimeSpan[];
}

/** An approved day off, keyed by the staff id (Workforce membership id). Reasons are never sent to the board. */
export interface BoardTimeOff extends TimeSpan {
  staffId: string;
}

/**
 * The board's availability input. `people` is keyed by staffId and is null when Calendar could not be read (then no
 * availability is shown and only time-off and overlap conflicts are computed).
 */
export interface BoardAvailability {
  people: Readonly<Record<string, StaffAvailability>> | null;
  timeOff: readonly BoardTimeOff[];
}

/** Conflict kinds, in precedence order: a shift shows the first that applies. */
export type ConflictKind = 'TIME_OFF' | 'OVERLAP' | 'OUTSIDE_AVAILABILITY';

type ConflictShift = Pick<ShiftDto, 'id' | 'staffId' | 'status' | 'startAt' | 'endAt'>;

const overlaps = (a: TimeSpan, b: TimeSpan) =>
  Date.parse(a.startAt) < Date.parse(b.endAt) && Date.parse(b.startAt) < Date.parse(a.endAt);

/** True when the merged windows contain all of [startAt, endAt). */
function covered(span: TimeSpan, windows: readonly TimeSpan[]): boolean {
  let cursor = Date.parse(span.startAt);
  const end = Date.parse(span.endAt);
  const sorted = windows
    .map((w) => ({ start: Date.parse(w.startAt), end: Date.parse(w.endAt) }))
    .sort((a, b) => a.start - b.start);
  for (const w of sorted) {
    if (w.start > cursor) break;
    if (w.end > cursor) cursor = w.end;
    if (cursor >= end) return true;
  }
  return cursor >= end;
}

/**
 * The conflict of each assigned, non-cancelled shift, keyed by shift id (shifts without one are absent).
 *   TIME_OFF             overlaps one of the person's approved days off
 *   OVERLAP              overlaps another of their shifts on this board, or time they are busy elsewhere
 *   OUTSIDE_AVAILABILITY they shared availability and it does not cover the whole shift
 * People who never shared get no OUTSIDE_AVAILABILITY. Conflicts are warnings: nothing here blocks a save.
 */
export function shiftConflicts(shifts: readonly ConflictShift[], availability: BoardAvailability): Record<string, ConflictKind> {
  const live = shifts.filter((s) => s.status !== 'CANCELLED' && s.staffId !== null);
  const out: Record<string, ConflictKind> = {};
  for (const s of live) {
    const staffId = s.staffId!;
    const person = availability.people?.[staffId];
    if (availability.timeOff.some((t) => t.staffId === staffId && overlaps(t, s))) {
      out[s.id] = 'TIME_OFF';
    } else if (
      live.some((o) => o.id !== s.id && o.staffId === staffId && overlaps(o, s)) ||
      (person?.busy ?? []).some((b) => overlaps(b, s))
    ) {
      out[s.id] = 'OVERLAP';
    } else if (person?.shared && !covered(s, person.windows)) {
      out[s.id] = 'OUTSIDE_AVAILABILITY';
    }
  }
  return out;
}

/** The es-PR reason for each conflict kind. */
export type ConflictLabels = Readonly<Record<ConflictKind, string>>;

/** Conflict reasons keyed by shift id, ready for toSchedulerShift's `conflictReasons`. */
export function conflictReasons(
  shifts: readonly ConflictShift[],
  availability: BoardAvailability,
  labels: ConflictLabels,
): Record<string, string> {
  return Object.fromEntries(Object.entries(shiftConflicts(shifts, availability)).map(([id, kind]) => [id, labels[kind]]));
}

/** A week-grid cell's availability cue: shaded when `available`; `text` is read on focus and shown on hover. */
export interface CellNote {
  available: boolean;
  text: string;
}

export interface CellNoteLabels {
  available(ranges: string): string;
  notAvailable: string;
  dayOff: string;
  busy: string;
}

/**
 * Availability cue per staff member and restaurant-local day, for people who shared (others get none: the row says
 * "Sin disponibilidad compartida"). `dayBounds` gives each day's [start, end) instants; `formatRange` writes a window.
 * Busy time elsewhere only adds the word "ocupado", never its hours. An approved day off is mentioned on its days.
 */
export function cellNotes(
  availability: BoardAvailability,
  staffIds: readonly string[],
  dayBounds: readonly { day: string; startAt: string; endAt: string }[],
  labels: CellNoteLabels,
  formatRange: (startAt: string, endAt: string) => string,
): Record<string, Record<string, CellNote>> {
  const out: Record<string, Record<string, CellNote>> = {};
  for (const staffId of staffIds) {
    const person = availability.people?.[staffId];
    if (!person?.shared) continue;
    const days: Record<string, CellNote> = {};
    for (const bounds of dayBounds) {
      const dayStart = Date.parse(bounds.startAt);
      const dayEnd = Date.parse(bounds.endAt);
      const pieces = person.windows
        .filter((w) => overlaps(w, bounds))
        .map((w) => ({
          startAt: new Date(Math.max(Date.parse(w.startAt), dayStart)).toISOString(),
          endAt: new Date(Math.min(Date.parse(w.endAt), dayEnd)).toISOString(),
        }));
      const parts = [pieces.length ? labels.available(pieces.map((p) => formatRange(p.startAt, p.endAt)).join(', ')) : labels.notAvailable];
      const dayOff = availability.timeOff.some((t) => t.staffId === staffId && overlaps(t, bounds));
      if (dayOff) parts.push(labels.dayOff);
      if (person.busy.some((b) => overlaps(b, bounds))) parts.push(labels.busy);
      // A day off is not shaded, even where the stated windows cover it.
      days[bounds.day] = { available: pieces.length > 0 && !dayOff, text: parts.join(' · ') };
    }
    out[staffId] = days;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Reverse: widget handler input -> request bodies (contracts: PatchShiftBody, AssignShiftBody,
// UnassignShiftBody, CreateShiftBody)
// ---------------------------------------------------------------------------------------------------------------

/** Shape of the widget's onMove input. */
export interface MoveInput {
  id: string;
  version: number;
  resourceId: string | null;
  start: string;
  end: string;
}

/** Shape of the widget's onResize input. */
export interface ResizeInput {
  id: string;
  version: number;
  start: string;
  end: string;
}

export interface PatchBody {
  version: number;
  startAt: string;
  endAt: string;
}

/** One request to the Workforce API. */
export type MoveStep =
  | { kind: 'patch'; body: PatchBody }
  | { kind: 'assign'; body: { version: number; staffId: string } }
  | { kind: 'unassign'; body: { version: number } };

/**
 * Time and resource both changed. The two requests run in order: the patch first (it bumps the version), then the
 * follow-up, whose `version` is the one the patch returned. Use moveFollowUp() to build it.
 */
export interface ReassignAndMove {
  kind: 'reassign-and-move';
  steps: [Extract<MoveStep, { kind: 'patch' }>, { kind: 'assign'; staffId: string } | { kind: 'unassign' }];
}

export type MovePlan = MoveStep | ReassignAndMove;

/**
 * Plans a move against the shift as the server last returned it. Returns null when nothing changed (the caller
 * should resolve the widget's promise without a request).
 *   time only                      -> patch
 *   resource to a person, same time -> assign
 *   resource to the open row, same time -> unassign
 *   both                            -> reassign-and-move
 * Times are compared as instants, so the same moment written with a different offset counts as unchanged.
 */
export function moveToPatch(input: MoveInput, current: ShiftDto): MovePlan | null {
  const timeChanged =
    Date.parse(input.start) !== Date.parse(current.startAt) || Date.parse(input.end) !== Date.parse(current.endAt);
  const currentResource = current.staffId ?? null;
  const nextResource = input.resourceId ?? null;
  const resourceChanged = currentResource !== nextResource;
  if (!timeChanged && !resourceChanged) return null;

  const patch: PatchBody = { version: input.version, startAt: input.start, endAt: input.end };
  if (!resourceChanged) return { kind: 'patch', body: patch };

  const reassign = (): MoveStep =>
    nextResource === null
      ? { kind: 'unassign', body: { version: input.version } }
      : { kind: 'assign', body: { version: input.version, staffId: nextResource } };

  if (!timeChanged) return reassign();

  const follow = nextResource === null ? { kind: 'unassign' as const } : { kind: 'assign' as const, staffId: nextResource };
  return { kind: 'reassign-and-move', steps: [{ kind: 'patch', body: patch }, follow] };
}

/** Builds the second request of a reassign-and-move, using the version returned by the patch. */
export function moveFollowUp(plan: ReassignAndMove, versionAfterPatch: number): MoveStep {
  const follow = plan.steps[1];
  return follow.kind === 'assign'
    ? { kind: 'assign', body: { version: versionAfterPatch, staffId: follow.staffId } }
    : { kind: 'unassign', body: { version: versionAfterPatch } };
}

/** Resize only changes times, so the result is always a patch body. */
export function resizeToPatch(input: ResizeInput): PatchBody {
  return { version: input.version, startAt: input.start, endAt: input.end };
}

export interface CreateContext {
  restaurantId: string;
  positionId: string;
}

/**
 * Body for a new shift. `staffId` is set only for a person's row; the open row creates an open shift (no staffId).
 * Source is always SCHEDULE here: a GIG needs an hourly rate that the widget does not collect.
 */
export function createToBody(
  input: { resourceId: string | null; start: string; end: string },
  ctx: CreateContext,
): CreateShiftBody {
  const body: CreateShiftBody = {
    restaurantId: ctx.restaurantId,
    positionId: ctx.positionId,
    startAt: input.start,
    endAt: input.end,
    source: 'SCHEDULE',
  };
  if (input.resourceId !== null) body.staffId = input.resourceId;
  return body;
}
