-- T803: restaurants with an unsettled failed charge cannot publish postings (docs/payments.md §2).
CREATE TABLE "payment_hold" (
    "match_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_hold_pkey" PRIMARY KEY ("match_id")
);

CREATE INDEX "payment_hold_restaurant_id_idx" ON "payment_hold"("restaurant_id");
