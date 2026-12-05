-- T1700: "Tipos de cocina" on the restaurant. Additive: existing rows get an empty list.
ALTER TABLE "restaurant" ADD COLUMN "cuisine_types" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
