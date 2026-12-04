// Read models for the payments UI (T804 prep). Workers see their own earnings; restaurants see their own charges.
import { ChargesQuery, EarningsQuery, type ChargesDto, type EarningsDto } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { PaymentsError, parseInput } from '../../server/errors';
import type { PaymentActor } from './payments';

const LIMIT = 200;

/** GET /earnings?from&to — the acting worker's payments by shift end, newest first. */
export async function earnings(prisma: PrismaClient, actor: PaymentActor, query: Record<string, string | undefined>): Promise<EarningsDto> {
  if (!actor.scopes.includes('payments:read')) throw new PaymentsError('FORBIDDEN');
  const q = parseInput(EarningsQuery, query);
  const rows = await prisma.payment.findMany({
    where: {
      workerUserId: actor.userId,
      ...(q.from || q.to ? { shiftEndAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) } } : {}),
    },
    orderBy: [{ shiftEndAt: 'desc' }, { id: 'asc' }],
    take: LIMIT,
  });
  return {
    items: rows.map((p) => ({
      matchId: p.matchId,
      restaurantName: p.restaurantName ?? '',
      hourlyRateCents: p.hourlyRateCents,
      minutes: p.confirmedMinutes ?? p.proposedMinutes ?? p.scheduledMinutes,
      payCents: p.payCents,
      status: p.status,
      shiftEndAt: p.shiftEndAt.toISOString(),
      paidAt: p.paidOutAt?.toISOString() ?? null,
    })),
  };
}

/** GET /charges?restaurantId — that restaurant's payments, newest shift first. The token's tenant must match. */
export async function charges(
  prisma: PrismaClient,
  actor: PaymentActor,
  query: Record<string, string | undefined>,
  feeEnabled: boolean,
): Promise<ChargesDto> {
  const q = parseInput(ChargesQuery, query);
  if (actor.tenantId !== q.restaurantId) throw new PaymentsError('FORBIDDEN_TENANT');
  if (!actor.scopes.includes('payments:read')) throw new PaymentsError('FORBIDDEN');
  const rows = await prisma.payment.findMany({
    where: { restaurantId: q.restaurantId },
    orderBy: [{ shiftEndAt: 'desc' }, { id: 'asc' }],
    take: LIMIT,
  });
  return {
    feeEnabled,
    items: rows.map((p) => ({
      matchId: p.matchId,
      workerUserId: p.workerUserId,
      hourlyRateCents: p.hourlyRateCents,
      scheduledMinutes: p.scheduledMinutes,
      proposedMinutes: p.proposedMinutes,
      confirmedMinutes: p.confirmedMinutes,
      payCents: p.payCents,
      feeCents: p.feeCents,
      totalChargeCents: p.totalChargeCents,
      status: p.status,
      failureCode: p.failureCode,
      shiftEndAt: p.shiftEndAt.toISOString(),
      autoConfirmAt: p.autoConfirmAt?.toISOString() ?? null,
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
      disputed: p.disputedAt !== null,
      autoPaid: p.autoPaid,
    })),
  };
}
