-- T1701: more photos. Additive only: new enum values the live code never writes, and new restaurant columns with a
-- default / nullable that the live code does not read.
--   GALLERY: a worker's extra photos (same access as PHOTO).
--   PLACE, MENU: a restaurant's photos of the place and its menu (same access as LOGO).

-- AlterEnum
ALTER TYPE "ImageKind" ADD VALUE 'GALLERY';
ALTER TYPE "ImageKind" ADD VALUE 'PLACE';
ALTER TYPE "ImageKind" ADD VALUE 'MENU';

-- AlterTable
ALTER TABLE "restaurant" ADD COLUMN "place_photo_urls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "menu_url" TEXT;
