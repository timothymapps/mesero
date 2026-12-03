-- CreateEnum
CREATE TYPE "OccupancyKind" AS ENUM ('SHIFT', 'RESERVED', 'IMPORTED_BUSY');

-- CreateEnum
CREATE TYPE "RuleKind" AS ENUM ('WEEKLY', 'ONE_OFF');

-- CreateTable
CREATE TABLE "occupancy_block" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "kind" "OccupancyKind" NOT NULL,
    "source_id" TEXT,
    "restaurant_id" TEXT,
    "reservation_expires_at" TIMESTAMPTZ(3),
    "replaces_block_id" TEXT,
    "idempotency_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "occupancy_block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "imported_calendar" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "range_start" TIMESTAMPTZ(3) NOT NULL,
    "range_end" TIMESTAMPTZ(3) NOT NULL,
    "block_count" INTEGER NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "imported_calendar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "availability_rule" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "RuleKind" NOT NULL,
    "weekday" INTEGER,
    "start_minute" INTEGER,
    "end_minute" INTEGER,
    "start_at" TIMESTAMPTZ(3),
    "end_at" TIMESTAMPTZ(3),
    "timezone" TEXT NOT NULL DEFAULT 'America/Puerto_Rico',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "availability_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "availability_share" (
    "user_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "availability_share_pkey" PRIMARY KEY ("user_id","restaurant_id")
);

-- CreateTable
CREATE TABLE "feed_token" (
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_token_pkey" PRIMARY KEY ("user_id")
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
CREATE UNIQUE INDEX "occupancy_block_idempotency_key_key" ON "occupancy_block"("idempotency_key");

-- CreateIndex
CREATE INDEX "occupancy_block_user_id_start_at_idx" ON "occupancy_block"("user_id", "start_at");

-- CreateIndex
CREATE INDEX "occupancy_block_kind_reservation_expires_at_idx" ON "occupancy_block"("kind", "reservation_expires_at");

-- CreateIndex
CREATE INDEX "occupancy_block_source_id_idx" ON "occupancy_block"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "imported_calendar_user_id_key" ON "imported_calendar"("user_id");

-- CreateIndex
CREATE INDEX "availability_rule_user_id_idx" ON "availability_rule"("user_id");

-- CreateIndex
CREATE INDEX "availability_share_restaurant_id_idx" ON "availability_share"("restaurant_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_token_token_hash_key" ON "feed_token"("token_hash");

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
