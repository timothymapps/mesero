-- CreateEnum
CREATE TYPE "PositionCode" AS ENUM ('SERVER', 'BUSSER', 'HOST', 'BARTENDER', 'COOK', 'DISHWASHER', 'MANAGER', 'OTHER');

-- CreateEnum
CREATE TYPE "TipPolicy" AS ENUM ('POOLED', 'INDIVIDUAL', 'NONE');

-- CreateEnum
CREATE TYPE "TimeBand" AS ENUM ('MORNING', 'LUNCH', 'AFTERNOON', 'DINNER', 'LATE');

-- CreateEnum
CREATE TYPE "PostingStatus" AS ENUM ('OPEN', 'FILLED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "OfferKind" AS ENUM ('OFFER', 'APPLICATION');

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('OFFERED', 'APPLIED', 'ACCEPTED_BY_WORKER', 'ACCEPTED_BY_RESTAURANT', 'DECLINED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('RESERVING', 'CONFIRMED', 'FAILED', 'COMPLETED', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RaterRole" AS ENUM ('RESTAURANT', 'WORKER');

-- CreateTable
CREATE TABLE "worker_profile" (
    "user_id" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_initial" TEXT NOT NULL,
    "bio" TEXT,
    "photo_url" TEXT,
    "positions" "PositionCode"[],
    "town_codes" TEXT[],
    "preferred_days" INTEGER[],
    "preferred_bands" "TimeBand"[],
    "max_hours_per_week" INTEGER,
    "min_hourly_cents" INTEGER,
    "min_shift_minutes" INTEGER,
    "max_shift_minutes" INTEGER,
    "discoverable" BOOLEAN NOT NULL DEFAULT false,
    "phone_verified" BOOLEAN NOT NULL DEFAULT false,
    "rating_avg" DOUBLE PRECISION,
    "rating_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "worker_profile_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "restaurant_public" (
    "restaurant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "town_code" TEXT NOT NULL,
    "description" TEXT,
    "logo_url" TEXT,
    "tip_policy" "TipPolicy" NOT NULL,
    "tip_note" TEXT,
    "is_listed" BOOLEAN NOT NULL,
    "rating_avg" DOUBLE PRECISION,
    "rating_count" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "restaurant_public_pkey" PRIMARY KEY ("restaurant_id")
);

-- CreateTable
CREATE TABLE "worker_availability" (
    "user_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "windows" JSONB NOT NULL,
    "version" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "worker_availability_pkey" PRIMARY KEY ("user_id","restaurant_id")
);

-- CreateTable
CREATE TABLE "block" (
    "user_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "blocked_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "block_pkey" PRIMARY KEY ("user_id","restaurant_id")
);

-- CreateTable
CREATE TABLE "posting" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "shift_id" TEXT NOT NULL,
    "position_code" "PositionCode" NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "hourly_rate_cents" INTEGER NOT NULL,
    "tip_policy" "TipPolicy" NOT NULL,
    "tip_note" TEXT,
    "note" TEXT,
    "status" "PostingStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "posting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offer" (
    "id" TEXT NOT NULL,
    "posting_id" TEXT NOT NULL,
    "kind" "OfferKind" NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "worker_user_id" TEXT NOT NULL,
    "status" "OfferStatus" NOT NULL,
    "hourly_rate_cents" INTEGER NOT NULL,
    "tip_policy" "TipPolicy" NOT NULL,
    "message" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match" (
    "id" TEXT NOT NULL,
    "offer_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "worker_user_id" TEXT NOT NULL,
    "shift_id" TEXT NOT NULL,
    "status" "MatchStatus" NOT NULL DEFAULT 'RESERVING',
    "failure_reason" TEXT,
    "confirmed_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rating" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "rater_role" "RaterRole" NOT NULL,
    "stars" INTEGER NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report" (
    "id" TEXT NOT NULL,
    "reporter_id" TEXT NOT NULL,
    "target_user_id" TEXT,
    "target_restaurant_id" TEXT,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendation" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "candidate_id" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "reasons" TEXT[],
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendation_pkey" PRIMARY KEY ("id")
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
CREATE INDEX "worker_profile_discoverable_idx" ON "worker_profile"("discoverable");

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_public_slug_key" ON "restaurant_public"("slug");

-- CreateIndex
CREATE INDEX "restaurant_public_town_code_idx" ON "restaurant_public"("town_code");

-- CreateIndex
CREATE INDEX "worker_availability_restaurant_id_idx" ON "worker_availability"("restaurant_id");

-- CreateIndex
CREATE INDEX "block_restaurant_id_idx" ON "block"("restaurant_id");

-- CreateIndex
CREATE UNIQUE INDEX "posting_shift_id_key" ON "posting"("shift_id");

-- CreateIndex
CREATE INDEX "posting_status_start_at_idx" ON "posting"("status", "start_at");

-- CreateIndex
CREATE INDEX "posting_restaurant_id_status_idx" ON "posting"("restaurant_id", "status");

-- CreateIndex
CREATE INDEX "offer_worker_user_id_status_idx" ON "offer"("worker_user_id", "status");

-- CreateIndex
CREATE INDEX "offer_restaurant_id_status_idx" ON "offer"("restaurant_id", "status");

-- CreateIndex
CREATE INDEX "offer_status_expires_at_idx" ON "offer"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "offer_posting_id_worker_user_id_key" ON "offer"("posting_id", "worker_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_offer_id_key" ON "match"("offer_id");

-- CreateIndex
CREATE INDEX "match_worker_user_id_status_idx" ON "match"("worker_user_id", "status");

-- CreateIndex
CREATE INDEX "match_restaurant_id_status_idx" ON "match"("restaurant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "rating_match_id_rater_role_key" ON "rating"("match_id", "rater_role");

-- CreateIndex
CREATE INDEX "report_created_at_idx" ON "report"("created_at");

-- CreateIndex
CREATE INDEX "recommendation_mode_subject_id_score_idx" ON "recommendation"("mode", "subject_id", "score");

-- CreateIndex
CREATE UNIQUE INDEX "recommendation_mode_subject_id_candidate_id_key" ON "recommendation"("mode", "subject_id", "candidate_id");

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
ALTER TABLE "offer" ADD CONSTRAINT "offer_posting_id_fkey" FOREIGN KEY ("posting_id") REFERENCES "posting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match" ADD CONSTRAINT "match_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rating" ADD CONSTRAINT "rating_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
