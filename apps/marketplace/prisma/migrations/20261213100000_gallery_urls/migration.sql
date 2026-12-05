-- T1701: up to 2 more worker photos next to the main one, same visibility as photo_url.
-- Additive only: a new column with a default; the live code does not read it.
ALTER TABLE "worker_profile" ADD COLUMN "gallery_urls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
