-- T1700: "Tipos de cocina" on the worker profile and on the restaurant read model. Additive: existing rows get an
-- empty list (a restaurant's list arrives with its next core.restaurant.updated).
ALTER TABLE "worker_profile" ADD COLUMN "cuisine_types" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "restaurant_public" ADD COLUMN "cuisine_types" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
