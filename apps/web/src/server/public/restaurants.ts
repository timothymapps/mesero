import {
  knownCuisineTypes,
  safeImageUrl,
  safeImageUrls,
  type ImageUrlPolicy,
  type RestaurantPublicDto,
  type TipPolicy,
  type TownCode,
} from '@mesero/contracts';
import type { PrismaClient } from 'generated/prisma/client';

/** Public view of a listed restaurant. Derived from the contract, without the fields this read never loads. */
export type PublicRestaurant = Omit<RestaurantPublicDto, 'isListed' | 'version'>;

const SLUG_PATTERN = /^[a-z0-9-]{2,80}$/;

/**
 * Returns the public profile of a restaurant, or null when the slug is malformed, unknown, or not listed.
 * Explicit `select` only: addressLine, memberships and any user data are never read. A stored logo that fails the
 * image URL rule (`images`, T1100) is returned as null; the photos of the place and the menu (T1701) likewise.
 */
export async function getPublicRestaurantBySlug(
  prisma: PrismaClient,
  slug: string,
  images: ImageUrlPolicy,
): Promise<PublicRestaurant | null> {
  if (!SLUG_PATTERN.test(slug)) return null;

  const row = await prisma.restaurant.findFirst({
    where: { slug, isListed: true },
    select: {
      id: true,
      name: true,
      slug: true,
      townCode: true,
      description: true,
      logoUrl: true,
      placePhotoUrls: true,
      menuUrl: true,
      tipPolicy: true,
      tipNote: true,
      cuisineTypes: true,
    },
  });
  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    townCode: row.townCode as TownCode,
    description: row.description,
    logoUrl: safeImageUrl(row.logoUrl, images),
    placePhotoUrls: safeImageUrls(row.placePhotoUrls, images),
    menuUrl: safeImageUrl(row.menuUrl, images),
    tipPolicy: row.tipPolicy as TipPolicy,
    tipNote: row.tipNote,
    cuisineTypes: knownCuisineTypes(row.cuisineTypes),
  };
}
