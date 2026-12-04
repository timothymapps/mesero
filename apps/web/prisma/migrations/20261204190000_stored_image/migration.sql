-- CreateEnum
CREATE TYPE "ImageKind" AS ENUM ('PHOTO', 'LOGO');

-- CreateTable
CREATE TABLE "stored_image" (
    "id" TEXT NOT NULL,
    "kind" "ImageKind" NOT NULL,
    "subject_id" TEXT NOT NULL,
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "stored_image_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stored_image_kind_subject_id_idx" ON "stored_image"("kind", "subject_id");

-- CreateIndex
CREATE INDEX "stored_image_uploaded_by_created_at_idx" ON "stored_image"("uploaded_by", "created_at");
