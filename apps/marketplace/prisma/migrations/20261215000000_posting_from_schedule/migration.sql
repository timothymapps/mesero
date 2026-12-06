-- T1505 "Publicar como gig": a posting can reference an open schedule shift. Additive and backward compatible:
--   * from_schedule defaults to false, so code that predates it keeps inserting plain postings.
--   * one live posting per shift stays enforced (partial unique, created BEFORE the full unique is dropped, so there is
--     no moment without it); a CANCELLED/EXPIRED posting of a schedule shift no longer blocks posting that shift again.
--     Older code looks postings up by shift_id with a plain WHERE, which the new btree index still serves.

-- AlterTable
ALTER TABLE "posting" ADD COLUMN     "from_schedule" BOOLEAN NOT NULL DEFAULT false;

-- Hand-written (partial index; Prisma's schema cannot express it).
CREATE UNIQUE INDEX "posting_one_live_per_shift" ON "posting"("shift_id") WHERE status IN ('OPEN', 'FILLED');

-- CreateIndex
CREATE INDEX "posting_shift_id_idx" ON "posting"("shift_id");

-- DropIndex
DROP INDEX "posting_shift_id_key";
