-- CreateEnum
CREATE TYPE "PositionCode" AS ENUM ('SERVER', 'BUSSER', 'HOST', 'BARTENDER', 'COOK', 'DISHWASHER', 'MANAGER', 'OTHER');

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ASSIGNED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ShiftSource" AS ENUM ('SCHEDULE', 'GIG');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DENIED', 'CANCELLED');

-- CreateTable
CREATE TABLE "position" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "code" "PositionCode" NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "position_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_ref" (
    "membership_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "engagement" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_ref_pkey" PRIMARY KEY ("membership_id")
);

-- CreateTable
CREATE TABLE "shift" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "staff_id" TEXT,
    "position_id" TEXT NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "ShiftStatus" NOT NULL DEFAULT 'DRAFT',
    "source" "ShiftSource" NOT NULL DEFAULT 'SCHEDULE',
    "hourly_rate_cents" INTEGER,
    "note" TEXT,
    "reservation_id" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_off_request" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "time_off_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "swap_request" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "shift_id" TEXT NOT NULL,
    "from_staff_id" TEXT NOT NULL,
    "to_staff_id" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "swap_request_pkey" PRIMARY KEY ("id")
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
CREATE UNIQUE INDEX "position_restaurant_id_code_label_key" ON "position"("restaurant_id", "code", "label");

-- CreateIndex
CREATE INDEX "staff_ref_restaurant_id_status_idx" ON "staff_ref"("restaurant_id", "status");

-- CreateIndex
CREATE INDEX "staff_ref_user_id_idx" ON "staff_ref"("user_id");

-- CreateIndex
CREATE INDEX "shift_restaurant_id_start_at_idx" ON "shift"("restaurant_id", "start_at");

-- CreateIndex
CREATE INDEX "shift_staff_id_start_at_idx" ON "shift"("staff_id", "start_at");

-- CreateIndex
CREATE INDEX "time_off_request_restaurant_id_status_idx" ON "time_off_request"("restaurant_id", "status");

-- CreateIndex
CREATE INDEX "swap_request_restaurant_id_status_idx" ON "swap_request"("restaurant_id", "status");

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
ALTER TABLE "shift" ADD CONSTRAINT "shift_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_ref"("membership_id") ON DELETE SET NULL ON UPDATE CASCADE;
