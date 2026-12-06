// Time off (T304). A person asks for time off; a manager (shifts:write) approves or denies it. Approval does not
// change shifts. The decider may never decide their own request.
import { CreateTimeOffBody, DecisionBody, ListTimeOffQuery, type TimeOffDto } from '@mesero/contracts';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { parseInput, WorkforceError } from '../shifts/errors';
import { workforceTx, type Actor, type Result } from '../shifts/service';
import { findActiveRequester, requireActiveRequester } from '../staff/requester';
import { emitRequestEvent, type RequestEvent, type TimeOffEventType } from '../requests/events';

/** T1604: the request's state change and its outbox event share one transaction. No reason text in the event. */
function timeOffEvent(row: Row, type: TimeOffEventType, version: number, userId: string | null): RequestEvent<TimeOffEventType> {
  return {
    type,
    aggregateId: row.id,
    aggregateVersion: version,
    tenantId: row.restaurantId,
    data: {
      timeOffId: row.id,
      restaurantId: row.restaurantId,
      staffId: row.staffId,
      userId,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      status: row.status,
    },
  };
}

type Row = {
  id: string;
  restaurantId: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
  reason: string | null;
  status: TimeOffDto['status'];
};

const toDto = (r: Row): TimeOffDto => ({
  id: r.id,
  restaurantId: r.restaurantId,
  staffId: r.staffId,
  startAt: r.startAt.toISOString(),
  endAt: r.endAt.toISOString(),
  reason: r.reason,
  status: r.status,
});

export async function createTimeOff(prisma: PrismaClient, actor: Actor, input: unknown): Promise<Result<TimeOffDto>> {
  const body = parseInput(CreateTimeOffBody, input);
  if (!actor.tenantId || actor.tenantId !== body.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const requester = await requireActiveRequester(prisma, actor);
  const row = await workforceTx(prisma, async (tx) => {
    const created = await tx.timeOffRequest.create({
      data: {
        restaurantId: body.restaurantId,
        staffId: requester.membershipId,
        startAt: new Date(body.startAt),
        endAt: new Date(body.endAt),
        reason: body.reason ?? null,
        status: 'PENDING',
      },
    });
    await emitRequestEvent(tx, timeOffEvent(created, 'workforce.time_off.requested', 1, requester.userId));
    return created;
  });
  return { status: 201, body: toDto(row) };
}

/** Managers see the whole restaurant; everyone else sees only their own requests. */
export async function listTimeOff(
  prisma: PrismaClient,
  actor: Actor,
  rawQuery: unknown,
  opts: { manager: boolean },
): Promise<{ items: TimeOffDto[] }> {
  const q = parseInput(ListTimeOffQuery, rawQuery);
  if (!actor.tenantId || actor.tenantId !== q.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const where: Prisma.TimeOffRequestWhereInput = {
    restaurantId: q.restaurantId,
    ...(q.status ? { status: q.status } : {}),
    // T1600: only requests that overlap [from, to) (the board's week).
    ...(q.to ? { startAt: { lt: new Date(q.to) } } : {}),
    ...(q.from ? { endAt: { gt: new Date(q.from) } } : {}),
  };
  if (!opts.manager) {
    const me = await findActiveRequester(prisma, actor);
    if (!me) return { items: [] };
    where.staffId = me.membershipId;
  }
  const rows = await prisma.timeOffRequest.findMany({ where, orderBy: { startAt: 'asc' } });
  return { items: rows.map(toDto) };
}

export async function decideTimeOff(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  input: unknown,
): Promise<Result<TimeOffDto>> {
  const body = parseInput(DecisionBody, input);
  if (!actor.tenantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const tenant = actor.tenantId;
  const row = await prisma.timeOffRequest.findUnique({ where: { id } });
  if (!row || row.restaurantId !== tenant) throw new WorkforceError('NOT_FOUND');
  const requester = await prisma.staffRef.findUnique({ where: { membershipId: row.staffId } });
  if (requester?.userId === actor.userId) throw new WorkforceError('SELF_DECISION', 'you cannot decide your own request');

  const updated = await workforceTx(prisma, async (tx) => {
    const { count } = await tx.timeOffRequest.updateMany({
      where: { id, restaurantId: tenant, status: 'PENDING' },
      data: { status: body.decision, decidedBy: actor.userId, decidedAt: new Date() },
    });
    if (count === 0) {
      const exists = await tx.timeOffRequest.findFirst({ where: { id, restaurantId: tenant }, select: { id: true } });
      throw new WorkforceError(exists ? 'CONFLICT' : 'NOT_FOUND', 'time off request is already decided');
    }
    const after = await tx.timeOffRequest.findUniqueOrThrow({ where: { id } });
    await emitRequestEvent(
      tx,
      timeOffEvent(
        after,
        body.decision === 'APPROVED' ? 'workforce.time_off.approved' : 'workforce.time_off.rejected',
        2,
        requester?.userId ?? null,
      ),
    );
    return after;
  });
  return { status: 200, body: toDto(updated) };
}

/** T1505: the requester withdraws their own PENDING request (→ CANCELLED). Anyone else's request is NOT_FOUND. */
export async function cancelTimeOff(prisma: PrismaClient, actor: Actor, id: string): Promise<Result<TimeOffDto>> {
  if (!actor.tenantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const tenant = actor.tenantId;
  const me = await findActiveRequester(prisma, actor);
  const row = await prisma.timeOffRequest.findUnique({ where: { id } });
  if (!row || row.restaurantId !== tenant || !me || row.staffId !== me.membershipId) throw new WorkforceError('NOT_FOUND');
  if (row.status === 'CANCELLED') return { status: 200, body: toDto(row) };
  const updated = await workforceTx(prisma, async (tx) => {
    const { count } = await tx.timeOffRequest.updateMany({
      where: { id, restaurantId: tenant, staffId: me.membershipId, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    if (count === 0) throw new WorkforceError('CONFLICT', 'time off request is already decided');
    const after = await tx.timeOffRequest.findUniqueOrThrow({ where: { id } });
    await emitRequestEvent(tx, timeOffEvent(after, 'workforce.time_off.cancelled', 2, me.userId));
    return after;
  });
  return { status: 200, body: toDto(updated) };
}
