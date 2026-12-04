// Core write for a restaurant's logo (T1104): the change, its version bump and `core.restaurant.updated` (which
// carries logoUrl to Marketplace) in one transaction, like updateRestaurant.
import type { PrismaClient } from '../../generated/prisma/client';
import { emitRestaurantUpdated } from '../events/core-events';
import { outboxFor } from '../events/outbox';

export async function writeRestaurantLogo(prisma: PrismaClient, restaurantId: string, logoUrl: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const updated = await tx.restaurant.update({
      where: { id: restaurantId },
      data: { logoUrl, version: { increment: 1 } },
    });
    await emitRestaurantUpdated(outboxFor(prisma, tx), updated);
  });
}
