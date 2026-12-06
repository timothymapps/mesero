-- T1605: managers join the restaurant_owner read model (OWNER | MANAGER). Additive: existing rows are owners.
ALTER TABLE "restaurant_owner" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'OWNER';
