// Shift domain service (T301). Every mutation is ONE database transaction that checks `version`, writes the
// outbox event and (when an Idempotency-Key is given) the idempotency row. Calendar occupancy follows the
// saga in docs/plan/api.md: reserve → local update → commit; release compensates any failure.
//
// Status rules (the spec leaves them implicit; recorded in MIGRATION_STATE.md):
//   DRAFT     not visible to staff yet; may or may not have a person.
//   PUBLISHED visible and open (no person).
//   ASSIGNED  visible and staffed.
//   publish: DRAFT → ASSIGNED when staffed, else PUBLISHED.
//   assign:  PUBLISHED → ASSIGNED; a DRAFT stays DRAFT.   unassign: ASSIGNED → PUBLISHED; a DRAFT stays DRAFT.
//   CANCELLED and COMPLETED are final for every operation here.
// Events: staffing a shift (assign, create with a person) → workforce.shift.assigned; publish → .published;
// cancel → .cancelled; every other change (create without a person, update, unassign) → .changed.
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import {
  AssignShiftBody,
  BEYOND_HORIZON_MESSAGE,
  BookGigShiftBody,
  CreateShiftBody,
  isBeyondHorizon,
  PatchShiftBody,
  PublishShiftsBody,
  UnassignShiftBody,
  type EventType,
  type ShiftDto,
} from '@mesero/contracts';
import { enqueue, prismaTx } from '@mesero/events';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { schemaOf } from '../../lib/db';
import { OccupiedError, type CalendarClient, type ReserveInput } from './calendar';
import { parseInput, pgCode, WorkforceError } from './errors';
import * as idem from './idempotency';

export interface Actor {
  /** Acting user (`sub` of the service token). */
  userId: string;
  /** Restaurant the token is scoped to (`tenant`). */
  tenantId?: string;
}

export interface Result<T> {
  status: number;
  body: T;
  /** True when the response came from a stored Idempotency-Key. */
  replayed?: boolean;
}

export interface ShiftDeps {
  prisma: PrismaClient;
  calendar: CalendarClient;
  /** Reservation TTL; the Calendar contract caps it at 600. */
  reservationTtlSeconds?: number;
}

type Tx = Prisma.TransactionClient;
type ShiftRow = NonNullable<Awaited<ReturnType<PrismaClient['shift']['findUnique']>>>;
const OPEN_STATES = new Set(['DRAFT', 'PUBLISHED', 'ASSIGNED']);

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────────

const parse = parseInput;

function requireTenant(actor: Actor, restaurantId: string): void {
  if (!actor.tenantId || actor.tenantId !== restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
}

/** Runs `fn` in one transaction with search_path pinned to this client's schema (the outbox SQL is unqualified). */
async function inTx<T>(prisma: PrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const searchPath = `"${schemaOf(prisma)}", public`;
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT set_config('search_path', $1, true)`, searchPath);
      return fn(tx);
    });
  } catch (e) {
    const code = pgCode(e);
    if (code === '23P01') throw new WorkforceError('SHIFT_OVERLAP');
    if (code === '23514') throw new WorkforceError('VALIDATION');
    throw e;
  }
}

/** Shift in the actor's tenant, or NOT_FOUND (other tenants' shifts are indistinguishable from missing). */
async function loadShift(db: PrismaClient | Tx, actor: Actor, shiftId: string): Promise<ShiftRow> {
  const s = await db.shift.findUnique({ where: { id: shiftId } });
  if (!s || !actor.tenantId || s.restaurantId !== actor.tenantId) throw new WorkforceError('NOT_FOUND');
  return s;
}

/** Version-checked update; 0 rows → NOT_FOUND or CONFLICT. Returns the new row. */
async function guardedUpdate(
  tx: Tx,
  shiftId: string,
  version: number,
  data: Prisma.ShiftUncheckedUpdateManyInput,
): Promise<ShiftRow> {
  const { count } = await tx.shift.updateMany({
    where: { id: shiftId, version },
    data: { ...data, version: { increment: 1 } },
  });
  if (count === 0) {
    const exists = await tx.shift.findUnique({ where: { id: shiftId }, select: { id: true } });
    throw new WorkforceError(exists ? 'CONFLICT' : 'NOT_FOUND');
  }
  return tx.shift.findUniqueOrThrow({ where: { id: shiftId } });
}

async function activeStaff(db: PrismaClient | Tx, restaurantId: string, by: { staffId?: string; userId?: string }) {
  const staff = await db.staffRef.findFirst({
    where: {
      restaurantId,
      status: 'ACTIVE',
      ...(by.staffId ? { membershipId: by.staffId } : { userId: by.userId }),
    },
  });
  if (!staff) throw new WorkforceError('UNPROCESSABLE', 'staff is not active in this restaurant');
  return staff;
}

/** A position a shift may be put on: in this restaurant and not archived (T1000). */
async function requirePosition(db: PrismaClient | Tx, restaurantId: string, positionId: string) {
  const p = await db.position.findFirst({ where: { id: positionId, restaurantId } });
  if (!p) throw new WorkforceError('UNPROCESSABLE', 'position is not in this restaurant');
  if (p.archivedAt) throw new WorkforceError('POSITION_ARCHIVED', 'position is archived');
  return p;
}

export async function toDto(db: PrismaClient | Tx, s: ShiftRow): Promise<ShiftDto> {
  const [position, staff] = await Promise.all([
    db.position.findUniqueOrThrow({ where: { id: s.positionId }, select: { code: true } }),
    s.staffId ? db.staffRef.findUnique({ where: { membershipId: s.staffId } }) : Promise.resolve(null),
  ]);
  return {
    id: s.id,
    restaurantId: s.restaurantId,
    staffId: s.staffId,
    userId: staff?.userId ?? null,
    staffName: staff?.displayName ?? null,
    positionId: s.positionId,
    positionCode: position.code,
    startAt: s.startAt.toISOString(),
    endAt: s.endAt.toISOString(),
    status: s.status,
    source: s.source,
    hourlyRateCents: s.hourlyRateCents,
    note: s.note,
    version: s.version,
  };
}

/**
 * Writes the outbox row for a shift change. `previousUserId` (T1504) names the person an unassign removed, since
 * `userId` is already empty in the payload. `reverted` (T1607) marks a saga's compensation; `previous.userId` then
 * names who briefly held the shift.
 */
async function emit(
  tx: Tx,
  type: EventType,
  dto: ShiftDto,
  previous: { userId?: string | null; status?: ShiftDto['status']; reverted?: boolean } = {},
): Promise<void> {
  await enqueue(prismaTx(tx), {
    type,
    aggregateId: dto.id,
    aggregateVersion: dto.version,
    tenantId: dto.restaurantId,
    data: {
      shiftId: dto.id,
      restaurantId: dto.restaurantId,
      staffId: dto.staffId,
      userId: dto.userId,
      startAt: dto.startAt,
      endAt: dto.endAt,
      positionId: dto.positionId,
      version: dto.version,
      status: dto.status,
      ...(previous.userId ? { previousUserId: previous.userId } : {}),
      ...(previous.status ? { previousStatus: previous.status } : {}),
      ...(previous.reverted ? { reverted: true } : {}),
    },
  } as Parameters<typeof enqueue>[1]);
}

/** How long a duplicate waits for an in-flight request with the same key before answering 409 CONFLICT. */
const IDEMPOTENCY_WAIT_MS = 5_000;

/**
 * Idempotency wrapper. `run` gets a `remember` to call inside its transaction with the final response.
 * The key is claimed BEFORE any side effect, so a concurrent duplicate never runs the saga; it waits for the
 * owner's stored response. Each attempt reserves Calendar time with its own key and releases it on failure.
 */
async function idempotent<T>(
  deps: ShiftDeps,
  actor: Actor,
  req: Omit<idem.IdemRequest, 'key'> & { key?: string },
  run: (remember: (tx: Tx, res: Result<T>) => Promise<void>) => Promise<Result<T>>,
): Promise<Result<T>> {
  if (!req.key) return run(async () => {});
  const full = req as idem.IdemRequest;
  const scoped = idem.scopedKey(actor.userId, full);
  const hash = idem.requestHash(full);
  const deadline = Date.now() + IDEMPOTENCY_WAIT_MS;
  let token: Date;
  for (;;) {
    const c = await idem.claim(deps.prisma, scoped, hash);
    if (c.kind === 'stored') return { status: c.res.status, body: c.res.body as T, replayed: true };
    if (c.kind === 'claimed') {
      token = c.token;
      break;
    }
    if (Date.now() > deadline) throw new WorkforceError('CONFLICT', 'a request with this Idempotency-Key is in progress');
    await new Promise((r) => setTimeout(r, 25));
  }
  try {
    return await run((tx, res) => idem.complete(tx, scoped, token, { status: res.status, body: res.body }));
  } catch (e) {
    await idem.abandon(deps.prisma, scoped, token).catch(() => {});
    throw e;
  }
}

/** Fresh key per attempt: an attempt that dies before its transaction leaves a reservation that expires by TTL. */
async function reserve(deps: ShiftDeps, input: Omit<ReserveInput, 'ttlSeconds'>) {
  try {
    return await deps.calendar.reserve({ ...input, ttlSeconds: deps.reservationTtlSeconds ?? 120 }, randomUUID());
  } catch (e) {
    if (e instanceof OccupiedError) throw new WorkforceError('OCCUPIED');
    // Fail closed: without a reservation we cannot rule out a double booking.
    throw new WorkforceError('UNAVAILABLE', 'calendar unavailable');
  }
}

/** Best effort: Calendar also learns about the change from the outbox event, and reservations expire. */
async function safeRelease(deps: ShiftDeps, reservationId: string | null | undefined): Promise<void> {
  if (!reservationId) return;
  try {
    await deps.calendar.release(reservationId);
  } catch {
    /* expires by TTL; Calendar reconciles from events */
  }
}

/** Commit with one retry. */
async function commitReservation(deps: ShiftDeps, reservationId: string, shiftId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await deps.calendar.commit(reservationId, shiftId);
      return true;
    } catch {
      /* retry once */
    }
  }
  return false;
}

/**
 * The `.changed` of a saga's compensation: `reverted: true` and the person who held the shift in between (T1607),
 * so Notifications can take back a "Tienes un turno nuevo" instead of telling the restored holder it changed.
 */
async function emitReverted(tx: Tx, row: ShiftRow, heldBy: string | null): Promise<void> {
  await emit(tx, 'workforce.shift.changed', await toDto(tx, row), { userId: heldBy, reverted: true });
}

/** The user behind a shift row's staffId (null when unstaffed). */
async function userOf(tx: Tx, row: ShiftRow): Promise<string | null> {
  if (!row.staffId) return null;
  const s = await tx.staffRef.findUnique({ where: { membershipId: row.staffId }, select: { userId: true } });
  return s?.userId ?? null;
}

/**
 * Compensation when Calendar commit fails after the local change committed: put the previous values back
 * (as a new version, with a reverted `.changed` event), forget the idempotency row so a retry re-runs, release.
 */
async function revert(
  deps: ShiftDeps,
  after: ShiftRow,
  restore: Prisma.ShiftUncheckedUpdateManyInput,
  idemScoped: string | null,
  reservationId: string,
): Promise<never> {
  try {
    await inTx(deps.prisma, async (tx) => {
      const heldBy = await userOf(tx, after);
      const row = await guardedUpdate(tx, after.id, after.version, restore);
      await emitReverted(tx, row, heldBy);
      if (idemScoped) await tx.idempotencyKey.deleteMany({ where: { key: idemScoped } });
    });
  } finally {
    await safeRelease(deps, reservationId);
  }
  throw new WorkforceError('UNAVAILABLE', 'calendar unavailable; change reverted');
}

const idemScopedOf = (actor: Actor, key: string | undefined, op: string, request: unknown) =>
  key ? idem.scopedKey(actor.userId, { key, op, request }) : null;

// ── operations ───────────────────────────────────────────────────────────────────────────────────────

export async function createShift(
  deps: ShiftDeps,
  actor: Actor,
  input: unknown,
  idempotencyKey?: string,
): Promise<Result<ShiftDto>> {
  const body = parse(CreateShiftBody, input);
  requireTenant(actor, body.restaurantId);
  // Scheduling horizon (T1503): a start past the limit is refused before any side effect.
  if (isBeyondHorizon(body.startAt)) throw new WorkforceError('BEYOND_HORIZON', BEYOND_HORIZON_MESSAGE);
  const op = 'shift.create';
  return idempotent<ShiftDto>(deps, actor, { key: idempotencyKey, op, request: body }, async (remember) => {
    await requirePosition(deps.prisma, body.restaurantId, body.positionId);
    const staff = body.staffId ? await activeStaff(deps.prisma, body.restaurantId, { staffId: body.staffId }) : null;
    const startAt = new Date(body.startAt);
    const endAt = new Date(body.endAt);
    const id = randomUUID();
    const reservation = staff
      ? await reserve(deps, { userId: staff.userId, restaurantId: body.restaurantId, startAt, endAt })
      : null;

    let created: { row: ShiftRow; dto: ShiftDto };
    try {
      created = await inTx(deps.prisma, async (tx) => {
        const row = await tx.shift.create({
          data: {
            id,
            restaurantId: body.restaurantId,
            positionId: body.positionId,
            staffId: staff?.membershipId ?? null,
            startAt,
            endAt,
            source: body.source,
            hourlyRateCents: body.hourlyRateCents ?? null,
            note: body.note ?? null,
            reservationId: reservation?.reservationId ?? null,
            createdBy: actor.userId,
          },
        });
        const dto = await toDto(tx, row);
        await emit(tx, staff ? 'workforce.shift.assigned' : 'workforce.shift.changed', dto);
        await remember(tx, { status: 201, body: dto });
        return { row, dto };
      });
    } catch (e) {
      await safeRelease(deps, reservation?.reservationId);
      throw e;
    }
    if (reservation && !(await commitReservation(deps, reservation.reservationId, id))) {
      // Undo the staffing (the shift stays as an open DRAFT gap).
      await revert(
        deps,
        created.row,
        { staffId: null, reservationId: null },
        idemScopedOf(actor, idempotencyKey, op, body),
        reservation.reservationId,
      );
    }
    return { status: 201, body: created.dto };
  });
}

export async function updateShift(
  deps: ShiftDeps,
  actor: Actor,
  shiftId: string,
  input: unknown,
  idempotencyKey?: string,
): Promise<Result<ShiftDto>> {
  const body = parse(PatchShiftBody, input);
  const op = 'shift.update';
  const request = { shiftId, ...body };
  return idempotent<ShiftDto>(deps, actor, { key: idempotencyKey, op, request }, async (remember) => {
    const before = await loadShift(deps.prisma, actor, shiftId);
    if (!OPEN_STATES.has(before.status)) throw new WorkforceError('CONFLICT', `shift is ${before.status}`);
    if (before.version !== body.version) throw new WorkforceError('CONFLICT');
    // Moving onto another position needs it active; a shift already on an archived position keeps it.
    if (body.positionId && body.positionId !== before.positionId) {
      await requirePosition(deps.prisma, before.restaurantId, body.positionId);
    }
    const startAt = body.startAt ? new Date(body.startAt) : before.startAt;
    const endAt = body.endAt ? new Date(body.endAt) : before.endAt;
    if (!(endAt > startAt)) throw new WorkforceError('VALIDATION', 'endAt must be after startAt');
    const timeChanged = startAt.getTime() !== before.startAt.getTime() || endAt.getTime() !== before.endAt.getTime();
    // Moving a shift to a start past the horizon is refused (T1503). A shift that already sits there is left alone
    // until its time changes.
    if (timeChanged && isBeyondHorizon(startAt)) throw new WorkforceError('BEYOND_HORIZON', BEYOND_HORIZON_MESSAGE);

    // A staffed shift that moves needs the new window in the person's calendar first.
    let reservation: { reservationId: string } | null = null;
    if (before.staffId && timeChanged) {
      const staff = await deps.prisma.staffRef.findUniqueOrThrow({ where: { membershipId: before.staffId } });
      reservation = await reserve(deps, {
        userId: staff.userId,
        restaurantId: before.restaurantId,
        startAt,
        endAt,
        ...(before.reservationId ? { replacesReservationId: before.reservationId } : {}),
      });
    }

    let updated: { row: ShiftRow; dto: ShiftDto };
    try {
      updated = await inTx(deps.prisma, async (tx) => {
        const row = await guardedUpdate(tx, shiftId, body.version, {
          startAt,
          endAt,
          ...(body.positionId ? { positionId: body.positionId } : {}),
          ...(body.note !== undefined ? { note: body.note } : {}),
          ...(reservation ? { reservationId: reservation.reservationId } : {}),
        });
        const dto = await toDto(tx, row);
        await emit(tx, 'workforce.shift.changed', dto);
        await remember(tx, { status: 200, body: dto });
        return { row, dto };
      });
    } catch (e) {
      await safeRelease(deps, reservation?.reservationId);
      throw e;
    }
    if (reservation) {
      if (!(await commitReservation(deps, reservation.reservationId, shiftId))) {
        await revert(
          deps,
          updated.row,
          {
            startAt: before.startAt,
            endAt: before.endAt,
            positionId: before.positionId,
            note: before.note,
            reservationId: before.reservationId,
          },
          idemScopedOf(actor, idempotencyKey, op, request),
          reservation.reservationId,
        );
      }
      await safeRelease(deps, before.reservationId);
    }
    return { status: 200, body: updated.dto };
  });
}

/** DELETE /shifts/{id}: soft cancel. Idempotent without a key (a cancelled shift is returned as is). */
export async function cancelShift(deps: ShiftDeps, actor: Actor, shiftId: string): Promise<Result<ShiftDto>> {
  const before = await loadShift(deps.prisma, actor, shiftId);
  if (before.status === 'CANCELLED') return { status: 200, body: await toDto(deps.prisma, before) };
  if (before.status === 'COMPLETED') throw new WorkforceError('CONFLICT', 'shift is COMPLETED');
  const dto = await inTx(deps.prisma, async (tx) => {
    const row = await guardedUpdate(tx, shiftId, before.version, { status: 'CANCELLED', reservationId: null });
    const d = await toDto(tx, row);
    await emit(tx, 'workforce.shift.cancelled', d, { status: before.status });
    return d;
  });
  await safeRelease(deps, before.reservationId);
  return { status: 200, body: dto };
}

export async function assignShift(
  deps: ShiftDeps,
  actor: Actor,
  shiftId: string,
  input: unknown,
  idempotencyKey?: string,
): Promise<Result<ShiftDto>> {
  const body = parse(AssignShiftBody, input);
  const op = 'shift.assign';
  const request = { shiftId, ...body };
  return idempotent<ShiftDto>(deps, actor, { key: idempotencyKey, op, request }, async (remember) => {
    const before = await loadShift(deps.prisma, actor, shiftId);
    if (!OPEN_STATES.has(before.status)) throw new WorkforceError('CONFLICT', `shift is ${before.status}`);
    if (before.version !== body.version) throw new WorkforceError('CONFLICT');
    if (before.staffId) throw new WorkforceError('CONFLICT', 'shift already has a person; unassign first');
    const staff = await activeStaff(
      deps.prisma,
      before.restaurantId,
      'staffId' in body ? { staffId: body.staffId } : { userId: body.userId },
    );

    const reservation = await reserve(
      deps,
      { userId: staff.userId, restaurantId: before.restaurantId, startAt: before.startAt, endAt: before.endAt },
    );
    let assigned: { row: ShiftRow; dto: ShiftDto };
    try {
      assigned = await inTx(deps.prisma, async (tx) => {
        const row = await guardedUpdate(tx, shiftId, body.version, {
          staffId: staff.membershipId,
          reservationId: reservation.reservationId,
          status: before.status === 'PUBLISHED' ? 'ASSIGNED' : before.status,
        });
        const dto = await toDto(tx, row);
        await emit(tx, 'workforce.shift.assigned', dto);
        await remember(tx, { status: 200, body: dto });
        return { row, dto };
      });
    } catch (e) {
      await safeRelease(deps, reservation.reservationId);
      throw e;
    }
    if (!(await commitReservation(deps, reservation.reservationId, shiftId))) {
      await revert(
        deps,
        assigned.row,
        { staffId: null, reservationId: null, status: before.status },
        idemScopedOf(actor, idempotencyKey, op, request),
        reservation.reservationId,
      );
    }
    return { status: 200, body: assigned.dto };
  });
}

/** Staff status of a marketplace booking: never ACTIVE, so never schedulable or listed as staff. */
export const BOOKING_STATUS = 'BOOKING';

/** One BOOKING staff_ref per (restaurant, worker); UUID-shaped and stable, never a real membership id. */
export function bookingStaffId(restaurantId: string, userId: string): string {
  const h = createHash('sha256').update(`gig-booking:${restaurantId}:${userId}`).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Marketplace booking (T609): puts a marketplace worker on an open GIG shift with the same reserve → update →
 * commit saga as assign. The route only accepts Marketplace-issued tokens. The worker gets (or reuses) a BOOKING
 * staff_ref, which is not ACTIVE, so they can never be assigned to anything else or show in the staff list.
 * Calendar conflicts → 409 OCCUPIED; shift taken/closed → 409 CONFLICT. Status becomes ASSIGNED (the booking is
 * the publication to that worker).
 */
export async function bookGigShift(
  deps: ShiftDeps,
  actor: Actor,
  shiftId: string,
  input: unknown,
  idempotencyKey?: string,
): Promise<Result<ShiftDto>> {
  const body = parse(BookGigShiftBody, input);
  if (!idempotencyKey) throw new WorkforceError('VALIDATION', 'Idempotency-Key header is required', { 'idempotency-key': 'required' });
  const op = 'shift.book';
  const request = { shiftId, ...body };
  return idempotent<ShiftDto>(deps, actor, { key: idempotencyKey, op, request }, async (remember) => {
    const before = await loadShift(deps.prisma, actor, shiftId);
    if (before.source !== 'GIG') throw new WorkforceError('UNPROCESSABLE', 'only GIG shifts can be booked');
    if (before.status !== 'DRAFT' && before.status !== 'PUBLISHED') throw new WorkforceError('CONFLICT', `shift is ${before.status}`);
    if (before.staffId) throw new WorkforceError('CONFLICT', 'shift already has a person');
    const staffId = bookingStaffId(before.restaurantId, body.userId);
    const existing = await deps.prisma.staffRef.findUnique({ where: { membershipId: staffId } });
    if (!existing) {
      await deps.prisma.staffRef.create({
        data: {
          membershipId: staffId,
          userId: body.userId,
          restaurantId: before.restaurantId,
          displayName: body.displayName,
          status: BOOKING_STATUS,
          engagement: 'GIG',
        },
      });
    } else if (existing.displayName !== body.displayName) {
      await deps.prisma.staffRef.update({ where: { membershipId: staffId }, data: { displayName: body.displayName } });
    }

    const reservation = await reserve(deps, {
      userId: body.userId,
      restaurantId: before.restaurantId,
      startAt: before.startAt,
      endAt: before.endAt,
    });
    let booked: { row: ShiftRow; dto: ShiftDto };
    try {
      booked = await inTx(deps.prisma, async (tx) => {
        const row = await guardedUpdate(tx, shiftId, before.version, {
          staffId,
          reservationId: reservation.reservationId,
          status: 'ASSIGNED',
        });
        const dto = await toDto(tx, row);
        await emit(tx, 'workforce.shift.assigned', dto);
        await remember(tx, { status: 200, body: dto });
        return { row, dto };
      });
    } catch (e) {
      await safeRelease(deps, reservation.reservationId);
      throw e;
    }
    if (!(await commitReservation(deps, reservation.reservationId, shiftId))) {
      await revert(
        deps,
        booked.row,
        { staffId: null, reservationId: null, status: before.status },
        idemScopedOf(actor, idempotencyKey, op, request),
        reservation.reservationId,
      );
    }
    return { status: 200, body: booked.dto };
  });
}

/**
 * Moves a staffed shift from its current person to another ACTIVE staff member in one step (used by an
 * approved swap; not exposed as its own route). Saga as assign: reserve the new person's time → local update
 * (+ `within`, e.g. claiming the swap as APPROVED, in the SAME transaction) → commit → `afterCommit` (its own
 * transaction, only once Calendar confirmed) → release the old person's reservation. If the commit fails, the
 * previous person is restored (with `onRevert` in that transaction) and UNAVAILABLE is thrown; `afterCommit` never
 * runs. Events that announce the outcome to people (T1607: `workforce.swap.approved`) belong in `afterCommit`, so a
 * rolled-back move is never announced. `expectedFromStaffId` guards against the shift having changed hands.
 */
export async function reassignShift(
  deps: ShiftDeps,
  actor: Actor,
  shiftId: string,
  args: {
    expectedFromStaffId: string;
    toStaffId: string;
    within?: (tx: Tx, dto: ShiftDto) => Promise<void>;
    onRevert?: (tx: Tx) => Promise<void>;
    afterCommit?: (tx: Tx, dto: ShiftDto) => Promise<void>;
  },
): Promise<ShiftDto> {
  const before = await loadShift(deps.prisma, actor, shiftId);
  if (!OPEN_STATES.has(before.status)) throw new WorkforceError('CONFLICT', `shift is ${before.status}`);
  if (before.staffId !== args.expectedFromStaffId) throw new WorkforceError('CONFLICT', 'shift is no longer assigned to the requester');
  if (args.toStaffId === before.staffId) throw new WorkforceError('UNPROCESSABLE', 'shift already belongs to that person');
  const staff = await activeStaff(deps.prisma, before.restaurantId, { staffId: args.toStaffId });

  const reservation = await reserve(deps, {
    userId: staff.userId,
    restaurantId: before.restaurantId,
    startAt: before.startAt,
    endAt: before.endAt,
  });
  let moved: { row: ShiftRow; dto: ShiftDto };
  try {
    moved = await inTx(deps.prisma, async (tx) => {
      const row = await guardedUpdate(tx, shiftId, before.version, {
        staffId: staff.membershipId,
        reservationId: reservation.reservationId,
      });
      const dto = await toDto(tx, row);
      await emit(tx, 'workforce.shift.assigned', dto);
      if (args.within) await args.within(tx, dto);
      return { row, dto };
    });
  } catch (e) {
    await safeRelease(deps, reservation.reservationId);
    throw e;
  }
  if (!(await commitReservation(deps, reservation.reservationId, shiftId))) {
    try {
      await inTx(deps.prisma, async (tx) => {
        const row = await guardedUpdate(tx, shiftId, moved.row.version, {
          staffId: before.staffId,
          reservationId: before.reservationId,
        });
        await emitReverted(tx, row, moved.dto.userId);
        if (args.onRevert) await args.onRevert(tx);
      });
    } finally {
      await safeRelease(deps, reservation.reservationId);
    }
    throw new WorkforceError('UNAVAILABLE', 'calendar unavailable; change reverted');
  }
  try {
    if (args.afterCommit) {
      const afterCommit = args.afterCommit;
      await inTx(deps.prisma, (tx) => afterCommit(tx, moved.dto));
    }
  } finally {
    await safeRelease(deps, before.reservationId);
  }
  return moved.dto;
}

/** Runs `fn` in one transaction with search_path pinned (for modules outside this file that write rows). */
export function workforceTx<T>(prisma: PrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inTx(prisma, fn);
}

export type { Tx as WorkforceTx };

export async function unassignShift(
  deps: ShiftDeps,
  actor: Actor,
  shiftId: string,
  input: unknown,
  idempotencyKey?: string,
): Promise<Result<ShiftDto>> {
  const body = parse(UnassignShiftBody, input);
  const op = 'shift.unassign';
  const request = { shiftId, ...body };
  let released: string | null = null;
  const res = await idempotent<ShiftDto>(deps, actor, { key: idempotencyKey, op, request }, async (remember) => {
    const before = await loadShift(deps.prisma, actor, shiftId);
    if (!OPEN_STATES.has(before.status)) throw new WorkforceError('CONFLICT', `shift is ${before.status}`);
    if (before.version !== body.version) throw new WorkforceError('CONFLICT');
    if (!before.staffId) throw new WorkforceError('CONFLICT', 'shift has no person');
    const removed = (await toDto(deps.prisma, before)).userId;
    const dto = await inTx(deps.prisma, async (tx) => {
      const row = await guardedUpdate(tx, shiftId, body.version, {
        staffId: null,
        reservationId: null,
        status: before.status === 'ASSIGNED' ? 'PUBLISHED' : before.status,
      });
      const d = await toDto(tx, row);
      await emit(tx, 'workforce.shift.changed', d, { userId: removed });
      await remember(tx, { status: 200, body: d });
      return d;
    });
    released = before.reservationId;
    return { status: 200, body: dto };
  });
  await safeRelease(deps, released);
  return res;
}

export interface PublishResult {
  published: ShiftDto[];
}

/** Publishes every DRAFT shift starting in [from, to). Shifts changed concurrently are skipped. */
export async function publishShifts(
  deps: ShiftDeps,
  actor: Actor,
  input: unknown,
  idempotencyKey?: string,
): Promise<Result<PublishResult>> {
  const body = parse(PublishShiftsBody, input);
  requireTenant(actor, body.restaurantId);
  const from = new Date(body.from);
  const to = new Date(body.to);
  if (!(to > from)) throw new WorkforceError('VALIDATION', 'to must be after from');
  return idempotent<PublishResult>(deps, actor, { key: idempotencyKey, op: 'shift.publish', request: body }, async (remember) => {
    const published = await inTx(deps.prisma, async (tx) => {
      const drafts = await tx.shift.findMany({
        where: { restaurantId: body.restaurantId, status: 'DRAFT', startAt: { gte: from, lt: to } },
        orderBy: { startAt: 'asc' },
      });
      const out: ShiftDto[] = [];
      for (const s of drafts) {
        const { count } = await tx.shift.updateMany({
          where: { id: s.id, version: s.version, status: 'DRAFT' },
          data: { status: s.staffId ? 'ASSIGNED' : 'PUBLISHED', version: { increment: 1 } },
        });
        if (count === 0) continue;
        const dto = await toDto(tx, await tx.shift.findUniqueOrThrow({ where: { id: s.id } }));
        await emit(tx, 'workforce.shift.published', dto);
        out.push(dto);
      }
      await remember(tx, { status: 200, body: { published: out } });
      return out;
    });
    return { status: 200, body: { published } };
  });
}
