// Shift swaps (T304). A person asks to hand one of their shifts to another ACTIVE person; a manager (shifts:write)
// approves or denies. An approved swap moves the shift through the shift service's reassign saga (reserve → local
// update → commit), and the SwapRequest goes APPROVED in the same transaction as the shift update.
// T1607: that APPROVED is a claim (decidedAt still empty) that blocks other decisions while Calendar commits. The
// approval becomes final (decidedAt set) together with its `workforce.swap.approved` event in a second transaction
// that runs only after the Calendar commit succeeded. If the saga reverts, the swap goes back to PENDING and no
// decision event was ever written, so the requester is never told "aprobado" for a move that did not happen.
import { CreateSwapBody, DecisionBody, ListSwapsQuery, type SwapDto } from '@mesero/contracts';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { parseInput, WorkforceError } from '../shifts/errors';
import { reassignShift, workforceTx, type Actor, type Result, type ShiftDeps, type WorkforceTx } from '../shifts/service';
import { findActiveRequester, requireActiveRequester } from '../staff/requester';
import { emitRequestEvent, type RequestEvent, type SwapEventType } from '../requests/events';

interface SwapPeople {
  fromUserId: string | null;
  toUserId: string | null;
  shiftStartAt: string;
  shiftEndAt: string;
}

/** T1604: the swap's outbox event. Names the people and shift only; no reason, no phone. */
function swapEvent(row: Row, type: SwapEventType, version: number, people: SwapPeople): RequestEvent<SwapEventType> {
  return {
    type,
    aggregateId: row.id,
    aggregateVersion: version,
    tenantId: row.restaurantId,
    data: {
      swapId: row.id,
      restaurantId: row.restaurantId,
      shiftId: row.shiftId,
      fromStaffId: row.fromStaffId,
      fromUserId: people.fromUserId,
      toStaffId: row.toStaffId,
      toUserId: people.toUserId,
      shiftStartAt: people.shiftStartAt,
      shiftEndAt: people.shiftEndAt,
      status: row.status,
    },
  };
}

type Row = {
  id: string;
  restaurantId: string;
  shiftId: string;
  fromStaffId: string;
  toStaffId: string;
  status: SwapDto['status'];
};

const toDto = (s: Row): SwapDto => ({
  id: s.id,
  shiftId: s.shiftId,
  fromStaffId: s.fromStaffId,
  toStaffId: s.toStaffId,
  status: s.status,
});

const OPEN_STATES = ['DRAFT', 'PUBLISHED', 'ASSIGNED'];

export async function createSwap(
  prisma: PrismaClient,
  actor: Actor,
  input: unknown,
): Promise<Result<SwapDto>> {
  const body = parseInput(CreateSwapBody, input);
  if (!body.toStaffId) throw new WorkforceError('VALIDATION', 'toStaffId is required', { toStaffId: 'required' });
  if (!actor.tenantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const tenant = actor.tenantId;
  const requester = await requireActiveRequester(prisma, actor);
  const toStaffId = body.toStaffId;

  const row = await workforceTx(prisma, async (tx: WorkforceTx) => {
    // Serialises concurrent swap requests for the same shift: the second waits here, then sees the first's row.
    await tx.$queryRawUnsafe('SELECT 1 FROM shift WHERE id = $1 FOR UPDATE', body.shiftId);
    const shift = await tx.shift.findUnique({ where: { id: body.shiftId } });
    if (!shift || shift.restaurantId !== tenant) throw new WorkforceError('NOT_FOUND');
    if (!OPEN_STATES.includes(shift.status)) throw new WorkforceError('CONFLICT', `shift is ${shift.status}`);
    if (!(shift.startAt > new Date())) throw new WorkforceError('CONFLICT', 'shift has already started');
    if (shift.staffId !== requester.membershipId) {
      throw new WorkforceError('UNPROCESSABLE', 'shift is not assigned to you');
    }
    if (toStaffId === requester.membershipId) throw new WorkforceError('UNPROCESSABLE', 'cannot swap with yourself');
    const target = await tx.staffRef.findFirst({
      where: { membershipId: toStaffId, restaurantId: tenant, status: 'ACTIVE' },
      select: { membershipId: true, userId: true },
    });
    if (!target) throw new WorkforceError('UNPROCESSABLE', 'target is not active staff in this restaurant');
    const pending = await tx.swapRequest.count({ where: { shiftId: body.shiftId, status: 'PENDING' } });
    if (pending > 0) throw new WorkforceError('CONFLICT', 'this shift already has a pending swap');
    const created = await tx.swapRequest.create({
      data: {
        restaurantId: tenant,
        shiftId: body.shiftId,
        fromStaffId: requester.membershipId,
        toStaffId,
        status: 'PENDING',
      },
    });
    await emitRequestEvent(
      tx,
      swapEvent(created, 'workforce.swap.requested', 1, {
        fromUserId: requester.userId,
        toUserId: target.userId,
        shiftStartAt: shift.startAt.toISOString(),
        shiftEndAt: shift.endAt.toISOString(),
      }),
    );
    return created;
  });
  return { status: 201, body: toDto(row) };
}

/** Managers see every swap of the restaurant; everyone else only swaps they are part of. */
export async function listSwaps(
  prisma: PrismaClient,
  actor: Actor,
  rawQuery: unknown,
  opts: { manager: boolean },
): Promise<{ items: SwapDto[] }> {
  const q = parseInput(ListSwapsQuery, rawQuery);
  if (!actor.tenantId || actor.tenantId !== q.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const where: Prisma.SwapRequestWhereInput = { restaurantId: q.restaurantId, ...(q.status ? { status: q.status } : {}) };
  if (!opts.manager) {
    const me = await findActiveRequester(prisma, actor);
    if (!me) return { items: [] };
    where.OR = [{ fromStaffId: me.membershipId }, { toStaffId: me.membershipId }];
  }
  const rows = await prisma.swapRequest.findMany({ where, orderBy: { id: 'asc' } });
  return { items: rows.map(toDto) };
}

export async function decideSwap(
  deps: ShiftDeps,
  actor: Actor,
  id: string,
  input: unknown,
): Promise<Result<SwapDto>> {
  const body = parseInput(DecisionBody, input);
  if (!actor.tenantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const tenant = actor.tenantId;
  const prisma = deps.prisma;
  const swap = await prisma.swapRequest.findUnique({ where: { id } });
  if (!swap || swap.restaurantId !== tenant) throw new WorkforceError('NOT_FOUND');
  if (swap.status !== 'PENDING') throw new WorkforceError('CONFLICT', `swap is ${swap.status}`);
  const from = await prisma.staffRef.findUnique({ where: { membershipId: swap.fromStaffId } });
  if (from?.userId === actor.userId) throw new WorkforceError('SELF_DECISION', 'you cannot decide your own swap');

  const fromUserId = from?.userId ?? null;
  if (body.decision === 'DENIED') {
    await workforceTx(prisma, async (tx) => {
      const { count } = await tx.swapRequest.updateMany({
        where: { id, restaurantId: tenant, status: 'PENDING' },
        data: { status: 'DENIED', decidedBy: actor.userId, decidedAt: new Date() },
      });
      if (count === 0) throw new WorkforceError('CONFLICT', 'swap is no longer pending');
      const after = await tx.swapRequest.findUniqueOrThrow({ where: { id } });
      const to = await tx.staffRef.findUnique({ where: { membershipId: after.toStaffId }, select: { userId: true } });
      const shift = await tx.shift.findUniqueOrThrow({ where: { id: after.shiftId } });
      await emitRequestEvent(
        tx,
        swapEvent(after, 'workforce.swap.rejected', 2, {
          fromUserId,
          toUserId: to?.userId ?? null,
          shiftStartAt: shift.startAt.toISOString(),
          shiftEndAt: shift.endAt.toISOString(),
        }),
      );
    });
  } else {
    await reassignShift(deps, actor, swap.shiftId, {
      expectedFromStaffId: swap.fromStaffId,
      toStaffId: swap.toStaffId,
      // With the shift move (same transaction): claim the swap so no second decision or cancel can race the saga.
      // No event yet: the move may still be rolled back (T1607).
      within: async (tx) => {
        const { count } = await tx.swapRequest.updateMany({
          where: { id, status: 'PENDING' },
          data: { status: 'APPROVED', decidedBy: actor.userId, decidedAt: null },
        });
        if (count === 0) throw new WorkforceError('CONFLICT', 'swap already decided');
      },
      // Calendar committed: the approval is final. decidedAt and the approved event commit together, so the event
      // exists if and only if the approval took effect. `dto` is the shift after the move (userId = the colleague).
      afterCommit: async (tx, dto) => {
        const { count } = await tx.swapRequest.updateMany({
          where: { id, status: 'APPROVED', decidedAt: null },
          data: { decidedAt: new Date() },
        });
        if (count === 0) return; // already finalized: write no second event
        const after = await tx.swapRequest.findUniqueOrThrow({ where: { id } });
        await emitRequestEvent(
          tx,
          swapEvent(after, 'workforce.swap.approved', 2, {
            fromUserId,
            toUserId: dto.userId,
            shiftStartAt: dto.startAt,
            shiftEndAt: dto.endAt,
          }),
        );
      },
      // Saga rolled back: the swap is PENDING again. Nothing was announced, so nothing is retracted.
      onRevert: async (tx) => {
        await tx.swapRequest.updateMany({
          where: { id, status: 'APPROVED', decidedAt: null },
          data: { status: 'PENDING', decidedBy: null, decidedAt: null },
        });
      },
    });
  }
  const updated = await prisma.swapRequest.findUniqueOrThrow({ where: { id } });
  return { status: 200, body: toDto(updated) };
}

/** T1505: the person who asked withdraws their own PENDING swap (→ CANCELLED). Anyone else's swap is NOT_FOUND. */
export async function cancelSwap(prisma: PrismaClient, actor: Actor, id: string): Promise<Result<SwapDto>> {
  if (!actor.tenantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const tenant = actor.tenantId;
  const me = await findActiveRequester(prisma, actor);
  const swap = await prisma.swapRequest.findUnique({ where: { id } });
  if (!swap || swap.restaurantId !== tenant || !me || swap.fromStaffId !== me.membershipId) throw new WorkforceError('NOT_FOUND');
  if (swap.status === 'CANCELLED') return { status: 200, body: toDto(swap) };
  const updated = await workforceTx(prisma, async (tx) => {
    const { count } = await tx.swapRequest.updateMany({
      where: { id, restaurantId: tenant, fromStaffId: me.membershipId, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    if (count === 0) throw new WorkforceError('CONFLICT', 'swap is no longer pending');
    const after = await tx.swapRequest.findUniqueOrThrow({ where: { id } });
    const to = await tx.staffRef.findUnique({ where: { membershipId: after.toStaffId }, select: { userId: true } });
    const shift = await tx.shift.findUniqueOrThrow({ where: { id: after.shiftId } });
    await emitRequestEvent(
      tx,
      swapEvent(after, 'workforce.swap.cancelled', 2, {
        fromUserId: me.userId,
        toUserId: to?.userId ?? null,
        shiftStartAt: shift.startAt.toISOString(),
        shiftEndAt: shift.endAt.toISOString(),
      }),
    );
    return after;
  });
  return { status: 200, body: toDto(updated) };
}
