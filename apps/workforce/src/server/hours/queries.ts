// Read query for scheduled hours (T303). Tenant-checked like the other reads; only the columns the maths needs are selected.
import { HoursQuery, type HoursDto } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { parseInput, WorkforceError } from '../shifts/errors';
import type { Actor } from '../shifts/service';
import { restaurantTimeZone, scheduledMinutes } from './hours';

const MAX_RANGE_MS = 366 * 24 * 60 * 60 * 1000;

/** Shifts that count as scheduled hours. DRAFT and CANCELLED never count. */
const COUNTED_STATUSES: ('ASSIGNED' | 'PUBLISHED' | 'COMPLETED')[] = ['ASSIGNED', 'PUBLISHED', 'COMPLETED'];

export async function getHours(prisma: PrismaClient, actor: Actor, rawQuery: unknown): Promise<HoursDto> {
  const q = parseInput(HoursQuery, rawQuery);
  if (!actor.tenantId || actor.tenantId !== q.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');

  const from = new Date(q.from);
  const to = new Date(q.to);
  if (to.getTime() <= from.getTime()) {
    throw new WorkforceError('VALIDATION', 'to must be after from', { to: 'to must be after from' });
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
    throw new WorkforceError('VALIDATION', 'range must be at most 366 days', { to: 'range must be at most 366 days' });
  }

  const rows = await prisma.shift.findMany({
    where: {
      restaurantId: q.restaurantId,
      status: { in: COUNTED_STATUSES },
      staffId: q.staffId ?? { not: null },
      startAt: { lt: to },
      endAt: { gt: from },
    },
    select: { staffId: true, startAt: true, endAt: true },
  });

  return {
    items: scheduledMinutes(
      rows.map((r) => ({ staffId: r.staffId as string, startAt: r.startAt, endAt: r.endAt })),
      { from, to },
      restaurantTimeZone(q.restaurantId),
    ),
  };
}
