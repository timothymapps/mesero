-- T805: dispute details and write-offs (docs/payments.md §5.1 P9, §5.3).
ALTER TABLE "payment" ADD COLUMN "disputed_by" TEXT,
ADD COLUMN "dispute_reason" TEXT,
ADD COLUMN "dispute_resolved_at" TIMESTAMPTZ(3),
ADD COLUMN "written_off_at" TIMESTAMPTZ(3);
