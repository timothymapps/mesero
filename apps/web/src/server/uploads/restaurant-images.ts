// Core write for a restaurant's photos of the place and its menu (T1701). Read, change and save happen in one
// transaction, serialized per restaurant, so two uploads at once cannot both take the last free slot; the version bump
// and `core.restaurant.updated` (which carries the photos to Marketplace) are in the same transaction.
import type { PrismaClient } from '../../generated/prisma/client';
import { emitRestaurantUpdated } from '../events/core-events';
import { outboxFor } from '../events/outbox';

export interface RestaurantImages {
  placePhotoUrls: string[];
  menuUrl: string | null;
}

export type ImagesChange = { ok: true; next: RestaurantImages } | { ok: false; code: string };

/**
 * Applies `change` to the restaurant's current photos and menu. `{ ok: false }` from `change` (a full list, an image
 * that is not there) writes nothing and is returned as is.
 */
export async function changeRestaurantImages(
  prisma: PrismaClient,
  restaurantId: string,
  change: (current: RestaurantImages) => ImagesChange,
): Promise<{ ok: true; images: RestaurantImages } | { ok: false; code: string }> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'restaurant-images:' + restaurantId}))`;
    const current = await tx.restaurant.findUnique({ where: { id: restaurantId }, select: { placePhotoUrls: true, menuUrl: true } });
    if (!current) return { ok: false as const, code: 'NOT_FOUND' };
    const result = change({ placePhotoUrls: [...current.placePhotoUrls], menuUrl: current.menuUrl });
    if (!result.ok) return result;
    const updated = await tx.restaurant.update({
      where: { id: restaurantId },
      data: { placePhotoUrls: result.next.placePhotoUrls, menuUrl: result.next.menuUrl, version: { increment: 1 } },
    });
    await emitRestaurantUpdated(outboxFor(prisma, tx), updated);
    return { ok: true as const, images: { placePhotoUrls: updated.placePhotoUrls, menuUrl: updated.menuUrl } };
  });
}
