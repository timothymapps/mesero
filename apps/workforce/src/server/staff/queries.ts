// Read queries for staff (T302). Staff come from the local staff_ref mirror; no contact details are stored or returned.
import { ListStaffQuery, type StaffDto } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { parseInput, WorkforceError } from '../shifts/errors';
import type { Actor } from '../shifts/service';

export async function listStaff(
  prisma: PrismaClient,
  actor: Actor,
  rawQuery: unknown,
): Promise<{ items: StaffDto[] }> {
  const q = parseInput(ListStaffQuery, rawQuery);
  if (!actor.tenantId || actor.tenantId !== q.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const rows = await prisma.staffRef.findMany({
    // Marketplace BOOKING refs (T609) are not staff: never listed.
    where: { restaurantId: q.restaurantId, ...(q.status ? { status: q.status } : { status: { not: 'BOOKING' } }) },
    orderBy: { displayName: 'asc' },
  });
  return {
    items: rows.map((r) => ({
      staffId: r.membershipId,
      userId: r.userId,
      displayName: r.displayName,
      engagement: r.engagement as StaffDto['engagement'],
      status: r.status as StaffDto['status'],
    })),
  };
}
