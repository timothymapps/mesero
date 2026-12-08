-- T1822: the in-app notifications list's read mark (one row per user). Additive: a new table; no existing code reads it.
-- CreateTable
CREATE TABLE "inbox_seen" (
    "user_id" TEXT NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inbox_seen_pkey" PRIMARY KEY ("user_id")
);
