-- CreateTable
CREATE TABLE "restaurant_ref" (
    "restaurant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "restaurant_ref_pkey" PRIMARY KEY ("restaurant_id")
);
