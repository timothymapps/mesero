'use server';

// Server Actions for the owner schedule board (T501). SECURITY CRITICAL: the client is never trusted.
// Every action takes restaurantId, re-runs requireUser() and requireMembership(OWNER | MANAGER), validates its
// inputs with the contracts' schemas before any service call, and checks that an existing shift belongs to the
// restaurant. Failures are returned as { ok: false, code, message } (Spanish copy); service errors never reach the
// client as thrown values.
import {
  AssignShiftBody,
  CreateShiftBody,
  Id,
  isBeyondHorizon,
  localDateKey,
  PatchShiftBody,
  PublishShiftsBody,
  type PublishShiftsResult,
  type ShiftDto,
} from '@mesero/contracts';
import { createToBody, moveFollowUp, moveToPatch, resizeToPatch, type MoveInput } from 'components/schedule/adapter';
import { addDays, parseWeekParam, weekBounds } from 'components/schedule/gaps/zone';
import { requireUser } from '../../../lib/session';
import { AuthzError, requireMembership } from '../../../server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce } from '../../../server/clients';
import type { CallContext } from '../../../server/clients/http';
import { copyKey } from './copy-key';
import { failure, type ActionCode, type ActionFailure, type ActionResult } from './result';

export type { ActionCode, ActionFailure, ActionResult } from './result';

const PAGE_SIZE = 100;
const MAX_PAGES = 10;
/** Most shifts a "copy previous week" call copies. */
const COPY_CAP = 300;
const COPY_CONCURRENCY = 5;
const WEEK_MS = 7 * 86_400_000;

export interface CreateShiftInput {
  restaurantId: string;
  /** null creates an open shift. */
  resourceId: string | null;
  positionId: string;
  start: string;
  end: string;
}

export interface MoveShiftInput {
  restaurantId: string;
  id: string;
  version: number;
  resourceId: string | null;
  start: string;
  end: string;
  /** New position (shift editor, T1203). Omitted or unchanged: the position is left as it is. */
  positionId?: string;
}

export interface ResizeShiftInput {
  restaurantId: string;
  id: string;
  version: number;
  start: string;
  end: string;
}

export interface CancelShiftInput {
  restaurantId: string;
  id: string;
}

export interface CopyResult {
  created: number;
  openedBecauseBusy: number;
  failed: number;
  /** True when the previous week had more than COPY_CAP shifts; only the first COPY_CAP were copied. */
  truncated: boolean;
  /** Previous-week shifts whose copy would start past the 3-month horizon (T1503). They are not copied. */
  skippedBeyondHorizon: number;
  /** Previous-week shifts whose copy would fall on a day already past (Puerto Rico time, T1504). Not copied. */
  skippedPast: number;
  /** The copies that were created (as DRAFT, or open when they fell back). */
  shifts: ShiftDto[];
}

type Scope = { ok: true; restaurantId: string; ctx: CallContext };

/** Re-checks the session and the membership on every call. Returns the scope or a failure. */
async function authorize(restaurantId: unknown): Promise<Scope | ActionFailure> {
  const id = Id.safeParse(restaurantId);
  if (!id.success) return failure('INVALID');
  const user = await requireUser();
  try {
    const { membership } = await requireMembership(id.data, ['OWNER', 'MANAGER']);
    const ctx = restaurantContext({ userId: user.id, restaurantId: id.data, role: membership.role });
    return { ok: true, restaurantId: id.data, ctx };
  } catch (error) {
    return failure(error instanceof AuthzError && error.code === 'NOT_FOUND' ? 'NOT_FOUND' : 'FORBIDDEN');
  }
}

/** Maps a thrown service error to an action code. Unknown errors are generic; their text is never exposed. */
function codeOf(error: unknown): ActionCode {
  if (error instanceof ServiceError) {
    switch (error.code) {
      case 'SHIFT_OVERLAP':
        return 'SHIFT_OVERLAP';
      case 'OCCUPIED':
        return 'OCCUPIED';
      case 'CONFLICT':
        return 'CONFLICT';
      case 'UNAVAILABLE':
        return 'UNAVAILABLE';
      case 'BEYOND_HORIZON':
        return 'BEYOND_HORIZON';
      case 'NOT_FOUND':
        return 'NOT_FOUND';
      case 'FORBIDDEN':
      case 'FORBIDDEN_TENANT':
        return 'FORBIDDEN';
      case 'VALIDATION':
      case 'UNPROCESSABLE':
        return 'INVALID';
      default:
        return 'GENERIC';
    }
  }
  if (error instanceof ServiceUnavailableError) return 'UNAVAILABLE';
  return 'GENERIC';
}

async function guarded<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (error) {
    return failure(codeOf(error));
  }
}

/** The shift as the server holds it now, or undefined when it cannot be read or is not this restaurant's. */
async function latestShift(scope: Scope, id: string): Promise<ShiftDto | undefined> {
  try {
    const shift = await workforce().getShift(scope.ctx, id);
    return shift.restaurantId === scope.restaurantId ? shift : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Runs a change to one existing shift. Reads the shift first and refuses it when it belongs to another restaurant.
 * On failure, returns the latest shift so the client can show the true state.
 */
async function shiftChange(
  scope: Scope,
  id: string,
  run: (current: ShiftDto) => Promise<ShiftDto>,
): Promise<ActionResult<ShiftDto>> {
  let current: ShiftDto;
  try {
    current = await workforce().getShift(scope.ctx, id);
  } catch (error) {
    return failure(codeOf(error));
  }
  if (current.restaurantId !== scope.restaurantId) return failure('NOT_FOUND');
  try {
    return { ok: true, data: await run(current) };
  } catch (error) {
    return failure(codeOf(error), await latestShift(scope, id));
  }
}

export async function createShift(input: CreateShiftInput): Promise<ActionResult<ShiftDto>> {
  const scope = await authorize(input?.restaurantId);
  if (!scope.ok) return scope;
  const resourceId = Id.nullable().safeParse(input.resourceId);
  const positionId = Id.safeParse(input.positionId);
  if (!resourceId.success || !positionId.success) return failure('INVALID');
  const body = CreateShiftBody.safeParse(
    createToBody(
      { resourceId: resourceId.data, start: input.start, end: input.end },
      { restaurantId: scope.restaurantId, positionId: positionId.data },
    ),
  );
  if (!body.success) return failure('INVALID');
  return guarded(async () => ({ ok: true, data: await workforce().createShift(scope.ctx, body.data, crypto.randomUUID()) }));
}

export async function moveShift(input: MoveShiftInput): Promise<ActionResult<ShiftDto>> {
  const scope = await authorize(input?.restaurantId);
  if (!scope.ok) return scope;
  const id = Id.safeParse(input.id);
  const resourceId = Id.nullable().safeParse(input.resourceId);
  const times = PatchShiftBody.safeParse({ version: input.version, startAt: input.start, endAt: input.end });
  const positionId = input.positionId === undefined ? undefined : Id.safeParse(input.positionId);
  if (!id.success || !resourceId.success || !times.success || positionId?.success === false) return failure('INVALID');
  const shiftId = id.data;
  const newPosition = positionId?.data;

  return shiftChange(scope, shiftId, async (current) => {
    const ctx = scope.ctx;
    // A position change is its own patch first; the move then uses the version that patch returned.
    let base = current;
    let version = input.version;
    if (newPosition !== undefined && newPosition !== current.positionId) {
      base = await workforce().updateShift(ctx, shiftId, { version, positionId: newPosition }, crypto.randomUUID());
      version = base.version;
    }
    const move: MoveInput = { id: shiftId, version, resourceId: resourceId.data, start: input.start, end: input.end };
    const plan = moveToPatch(move, base);
    if (plan === null) return base;
    if (plan.kind === 'patch') {
      return workforce().updateShift(ctx, shiftId, plan.body, crypto.randomUUID());
    }
    if (plan.kind === 'reassign-and-move') {
      // The patch bumps the version; the follow-up uses the version the patch returned.
      const patched = await workforce().updateShift(ctx, shiftId, plan.steps[0].body, crypto.randomUUID());
      const follow = moveFollowUp(plan, patched.version);
      return follow.kind === 'assign'
        ? assignTo(ctx, shiftId, patched, follow.body)
        : workforce().unassignShift(ctx, shiftId, follow.body, crypto.randomUUID());
    }
    if (plan.kind === 'assign') return assignTo(ctx, shiftId, base, plan.body);
    return workforce().unassignShift(ctx, shiftId, plan.body, crypto.randomUUID());
  });
}

/**
 * Workforce assigns only a shift with nobody on it ("unassign first"). Moving a shift from one person to another
 * (Sugeridos "Asignar", the editor's Empleado, a drag between rows) unassigns first, then assigns with the version
 * the unassign returned. If the assign then fails, the shift stays open and the caller shows the re-read shift.
 */
async function assignTo(
  ctx: Scope['ctx'],
  shiftId: string,
  current: ShiftDto,
  body: { version: number; staffId: string },
): Promise<ShiftDto> {
  let version = body.version;
  if (current.staffId !== null) {
    version = (await workforce().unassignShift(ctx, shiftId, { version }, crypto.randomUUID())).version;
  }
  return workforce().assignShift(ctx, shiftId, AssignShiftBody.parse({ ...body, version }), crypto.randomUUID());
}

export async function resizeShift(input: ResizeShiftInput): Promise<ActionResult<ShiftDto>> {
  const scope = await authorize(input?.restaurantId);
  if (!scope.ok) return scope;
  const id = Id.safeParse(input.id);
  const body = PatchShiftBody.safeParse(resizeToPatch({ id: input.id, version: input.version, start: input.start, end: input.end }));
  if (!id.success || !body.success) return failure('INVALID');
  const shiftId = id.data;
  return shiftChange(scope, shiftId, () =>
    workforce().updateShift(scope.ctx, shiftId, body.data, crypto.randomUUID()),
  );
}

export async function cancelShift(input: CancelShiftInput): Promise<ActionResult<ShiftDto>> {
  const scope = await authorize(input?.restaurantId);
  if (!scope.ok) return scope;
  const id = Id.safeParse(input.id);
  if (!id.success) return failure('INVALID');
  const shiftId = id.data;
  return shiftChange(scope, shiftId, () => workforce().cancelShift(scope.ctx, shiftId));
}

function isWeekStart(weekStart: unknown): weekStart is string {
  return typeof weekStart === 'string' && parseWeekParam(weekStart) === weekStart;
}

export async function publishWeek(restaurantId: string, weekStart: string): Promise<ActionResult<PublishShiftsResult>> {
  const scope = await authorize(restaurantId);
  if (!scope.ok) return scope;
  if (!isWeekStart(weekStart)) return failure('INVALID');
  const { from, to } = weekBounds(weekStart);
  const body = PublishShiftsBody.safeParse({ restaurantId: scope.restaurantId, from, to });
  if (!body.success) return failure('INVALID');
  return guarded(async () => ({
    ok: true,
    data: await workforce().publishShifts(scope.ctx, body.data, crypto.randomUUID()),
  }));
}

function plusWeek(iso: string): string {
  return new Date(Date.parse(iso) + WEEK_MS).toISOString();
}

/** Non-cancelled shifts of the previous week, at most COPY_CAP of them. */
async function loadCopySources(scope: Scope, from: string, to: string): Promise<{ sources: ShiftDto[]; truncated: boolean }> {
  const items: ShiftDto[] = [];
  let cursor: string | undefined;
  let more = false;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await workforce().listShifts(scope.ctx, {
      restaurantId: scope.restaurantId,
      from,
      to,
      limit: PAGE_SIZE,
      cursor,
    });
    for (const shift of page.items) if (shift.status !== 'CANCELLED') items.push(shift);
    more = Boolean(page.nextCursor);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return { sources: items.slice(0, COPY_CAP), truncated: items.length > COPY_CAP || more };
}

type CopyOutcome = { kind: 'created' | 'opened' | 'failed'; shift?: ShiftDto };

/**
 * One DRAFT copy, seven days later, with the same person and position. When the person is busy then, the copy is
 * created as an open shift instead.
 */
async function copyOne(scope: Scope, src: ShiftDto, weekStart: string): Promise<CopyOutcome> {
  const base = {
    restaurantId: scope.restaurantId,
    positionId: src.positionId,
    startAt: plusWeek(src.startAt),
    endAt: plusWeek(src.endAt),
    source: 'SCHEDULE' as const,
  };
  const withStaff = src.staffId ? { ...base, staffId: src.staffId } : base;
  const body = CreateShiftBody.safeParse(withStaff);
  if (!body.success) return { kind: 'failed' };
  try {
    const key = copyKey(scope.restaurantId, src.id, weekStart, src.staffId ? 'staffed' : 'open');
    return { kind: 'created', shift: await workforce().createShift(scope.ctx, body.data, key) };
  } catch (error) {
    const busy = error instanceof ServiceError && (error.code === 'SHIFT_OVERLAP' || error.code === 'OCCUPIED');
    if (!busy || !src.staffId) return { kind: 'failed' };
    const open = CreateShiftBody.safeParse(base);
    if (!open.success) return { kind: 'failed' };
    try {
      const key = copyKey(scope.restaurantId, src.id, weekStart, 'open');
      return { kind: 'opened', shift: await workforce().createShift(scope.ctx, open.data, key) };
    } catch {
      return { kind: 'failed' };
    }
  }
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limit) {
    out.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  }
  return out;
}

export async function copyPreviousWeek(restaurantId: string, weekStart: string): Promise<ActionResult<CopyResult>> {
  const scope = await authorize(restaurantId);
  if (!scope.ok) return scope;
  if (!isWeekStart(weekStart)) return failure('INVALID');
  const previous = weekBounds(addDays(weekStart, -7));
  return guarded(async () => {
    const { sources, truncated } = await loadCopySources(scope, previous.from, previous.to);
    // Copies that would fall on a day already past are skipped and counted (T1504); so are copies past the
    // horizon (T1503). Neither is sent.
    const now = new Date();
    const today = localDateKey(now);
    const notPast = sources.filter((src) => localDateKey(new Date(plusWeek(src.startAt))) >= today);
    const inHorizon = notPast.filter((src) => !isBeyondHorizon(plusWeek(src.startAt), now));
    const outcomes = await mapLimit(inHorizon, COPY_CONCURRENCY, (src) => copyOne(scope, src, weekStart));
    const shifts = outcomes.flatMap((o) => (o.shift ? [o.shift] : []));
    return {
      ok: true,
      data: {
        created: outcomes.filter((o) => o.kind === 'created').length,
        openedBecauseBusy: outcomes.filter((o) => o.kind === 'opened').length,
        failed: outcomes.filter((o) => o.kind === 'failed').length,
        truncated,
        skippedBeyondHorizon: notPast.length - inHorizon.length,
        skippedPast: sources.length - notPast.length,
        shifts,
      },
    };
  });
}
