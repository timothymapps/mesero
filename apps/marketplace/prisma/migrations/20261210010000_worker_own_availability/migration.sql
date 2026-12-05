-- T1400: the worker's own availability windows, not tied to a restaurant, for "Trabajos para ti".
-- Additive only: a new table the live code does not read; it fills from calendar.availability.updated.
CREATE TABLE "worker_own_availability" (
    "user_id" TEXT NOT NULL,
    "windows" JSONB NOT NULL,
    "version" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "worker_own_availability_pkey" PRIMARY KEY ("user_id")
);
