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
