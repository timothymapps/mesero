-- CreateTable
CREATE TABLE "availability_state" (
    "user_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "availability_state_pkey" PRIMARY KEY ("user_id")
);
