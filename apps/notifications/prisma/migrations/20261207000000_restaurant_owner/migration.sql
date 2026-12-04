-- CreateTable
CREATE TABLE "restaurant_owner" (
    "membership_id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "restaurant_owner_pkey" PRIMARY KEY ("membership_id")
);

-- CreateIndex
CREATE INDEX "restaurant_owner_restaurant_id_active_idx" ON "restaurant_owner"("restaurant_id", "active");
