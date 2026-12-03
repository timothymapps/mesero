// The requester of time off and swaps: the ACTIVE StaffRef of the acting user in the token's restaurant (T304).
import type { PrismaClient } from '../../generated/prisma/client';
import { WorkforceError } from '../shifts/errors';
import type { Actor } from '../shifts/service';

type Db = Pick<PrismaClient, 'staffRef'>;

/** The acting user's ACTIVE staff row in the tenant, or null. */
export function findActiveRequester(db: Db, actor: Actor) {
  if (!actor.tenantId) return Promise.resolve(null);
  return db.staffRef.findFirst({
    where: { restaurantId: actor.tenantId, userId: actor.userId, status: 'ACTIVE' },
  });
}

/** Same, but a missing staff row is 422 UNPROCESSABLE (creating time off or a swap needs a person). */
export async function requireActiveRequester(db: Db, actor: Actor) {
  const staff = await findActiveRequester(db, actor);
  if (!staff) throw new WorkforceError('UNPROCESSABLE', 'not active staff in this restaurant');
  return staff;
}
