-- T1701: the restaurant read model keeps the photos of the place (up to 2) and the menu photo, like the logo.
-- Additive only: new columns with a default / nullable; they fill from core.restaurant.updated.
ALTER TABLE "restaurant_public" ADD COLUMN "place_photo_urls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "menu_url" TEXT;
