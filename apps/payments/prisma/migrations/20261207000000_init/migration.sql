-- CreateSchema

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'REQUIRES_ACTION', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LedgerAccount" AS ENUM ('RESTAURANT_RECEIVABLE', 'WORKER_PAYABLE', 'PLATFORM_FEE', 'STRIPE_FEES', 'PLATFORM_CASH', 'PLATFORM_LOSS');

-- CreateTable
CREATE TABLE "connected_account" (
    "user_id" TEXT NOT NULL,
    "stripe_account_id" TEXT NOT NULL,
    "details_submitted" BOOLEAN NOT NULL DEFAULT false,
    "charges_enabled" BOOLEAN NOT NULL DEFAULT false,
    "payouts_enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "connected_account_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "customer_ref" (
    "restaurant_id" TEXT NOT NULL,
    "stripe_customer_id" TEXT NOT NULL,
    "default_payment_method_id" TEXT,

    CONSTRAINT "customer_ref_pkey" PRIMARY KEY ("restaurant_id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "worker_user_id" TEXT NOT NULL,
    "hourly_rate_cents" INTEGER NOT NULL,
    "scheduled_minutes" INTEGER NOT NULL,
    "confirmed_minutes" INTEGER,
    "adjustment_reason" TEXT,
    "pay_cents" INTEGER,
    "fee_cents" INTEGER,
    "total_charge_cents" INTEGER,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "stripe_payment_intent_id" TEXT,
    "stripe_transfer_id" TEXT,
    "failure_code" TEXT,
    "auto_confirm_at" TIMESTAMPTZ(3),
    "confirmed_at" TIMESTAMPTZ(3),
    "disputed_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entry" (
    "id" TEXT NOT NULL,
    "payment_id" TEXT NOT NULL,
    "account" "LedgerAccount" NOT NULL,
    "debit" INTEGER NOT NULL DEFAULT 0,
    "credit" INTEGER NOT NULL DEFAULT 0,
    "memo" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stripe_event" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stripe_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_event" (
    "id" TEXT NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "tenant_id" TEXT,
    "aggregate_id" TEXT NOT NULL,
    "aggregate_version" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_event" (
    "event_id" TEXT NOT NULL,
    "aggregate_id" TEXT NOT NULL,
    "aggregate_version" INTEGER NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "idempotency_key" (
    "key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_key_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "connected_account_stripe_account_id_key" ON "connected_account"("stripe_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_ref_stripe_customer_id_key" ON "customer_ref"("stripe_customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_match_id_key" ON "payment"("match_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_stripe_payment_intent_id_key" ON "payment"("stripe_payment_intent_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_stripe_transfer_id_key" ON "payment"("stripe_transfer_id");

-- CreateIndex
CREATE INDEX "payment_restaurant_id_status_idx" ON "payment"("restaurant_id", "status");

-- CreateIndex
CREATE INDEX "payment_worker_user_id_status_idx" ON "payment"("worker_user_id", "status");

-- CreateIndex
CREATE INDEX "payment_status_auto_confirm_at_idx" ON "payment"("status", "auto_confirm_at");

-- CreateIndex
CREATE INDEX "ledger_entry_payment_id_idx" ON "ledger_entry"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_seq_key" ON "outbox_event"("seq");

-- CreateIndex
CREATE INDEX "outbox_event_published_at_seq_idx" ON "outbox_event"("published_at", "seq");

-- CreateIndex
CREATE INDEX "outbox_event_aggregate_id_aggregate_version_idx" ON "outbox_event"("aggregate_id", "aggregate_version");

-- CreateIndex
CREATE INDEX "processed_event_aggregate_id_idx" ON "processed_event"("aggregate_id");

-- CreateIndex
CREATE INDEX "idempotency_key_created_at_idx" ON "idempotency_key"("created_at");

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Manual (docs/plan/schemas.md §5): a ledger line is a debit or a credit, never both, never negative.
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_sign_check"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND ("debit" = 0 OR "credit" = 0));

-- Manual: every payment's entries balance (sum of debits = sum of credits) at commit time. Deferred, so one
-- transaction can write both sides of a posting in any order.
CREATE FUNCTION "ledger_entry_assert_balanced"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pid TEXT := COALESCE(NEW."payment_id", OLD."payment_id");
  diff BIGINT;
BEGIN
  -- Qualified with the trigger's own schema: callers do not necessarily set search_path.
  EXECUTE format('SELECT COALESCE(SUM(debit), 0) - COALESCE(SUM(credit), 0) FROM %I.ledger_entry WHERE payment_id = $1', TG_TABLE_SCHEMA)
    INTO diff USING pid;
  IF diff <> 0 THEN
    RAISE EXCEPTION 'ledger for payment % does not balance (debits - credits = %)', pid, diff
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledger_entry_balanced"
  AFTER INSERT OR UPDATE OR DELETE ON "ledger_entry"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "ledger_entry_assert_balanced"();
