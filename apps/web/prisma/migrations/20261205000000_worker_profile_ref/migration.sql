-- T1208: Core's copy of who has a worker profile, from marketplace.profile.updated. Additive.
-- CreateTable
CREATE TABLE "worker_profile_ref" (
    "user_id" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "worker_profile_ref_pkey" PRIMARY KEY ("user_id")
);
