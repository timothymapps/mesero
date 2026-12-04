// "Can restaurant R see worker W's card?" (T1104). Web asks before it serves an uploaded worker photo to an owner or
// manager. The answer mirrors where the card already shows up for that restaurant:
//   - any offer, application or match between the two (a match always has its offer, so one lookup covers all
//     three; applying to a restaurant's gig shares the card with it even when the profile is not discoverable);
//   - otherwise the worker is discoverable and neither side has blocked the other (Buscar personal / Cubrir turnos).
// Returns a boolean only: nothing about the worker leaves this function.
import type { PrismaClient } from '../../generated/prisma/client';

type Db = Pick<PrismaClient, 'offer' | 'workerProfile' | 'block'>;

export async function canRestaurantSeeWorker(prisma: Db, restaurantId: string, workerUserId: string): Promise<boolean> {
  const related = await prisma.offer.findFirst({ where: { restaurantId, workerUserId }, select: { id: true } });
  if (related) return true;
  const [profile, block] = await Promise.all([
    prisma.workerProfile.findUnique({ where: { userId: workerUserId }, select: { discoverable: true } }),
    prisma.block.findUnique({ where: { userId_restaurantId: { userId: workerUserId, restaurantId } }, select: { userId: true } }),
  ]);
  return profile?.discoverable === true && block === null;
}
