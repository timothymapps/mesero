-- T803: columns for the charge/transfer flow (docs/payments.md §5). The table is empty until T803 ships, so the
-- required shift_end_at needs no backfill.
ALTER TABLE "payment" ADD COLUMN "proposed_minutes" INTEGER,
ADD COLUMN "stripe_charge_id" TEXT,
ADD COLUMN "stripe_fee_cents" INTEGER,
ADD COLUMN "charge_attempt" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "shift_end_at" TIMESTAMPTZ(3) NOT NULL,
ADD COLUMN "paid_out_at" TIMESTAMPTZ(3);
