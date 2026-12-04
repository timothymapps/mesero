-- T1105 Pago automático (additive): the restaurant's automatic-payment setting, its chosen workers, and the
-- auto_paid flag set on a payment at creation. Existing payments are unchanged (default false).
-- CreateEnum
CREATE TYPE "AutoPayMode" AS ENUM ('OFF', 'ALL', 'SELECTED');

-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "auto_paid" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "auto_pay_setting" (
    "restaurant_id" TEXT NOT NULL,
    "mode" "AutoPayMode" NOT NULL,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "auto_pay_setting_pkey" PRIMARY KEY ("restaurant_id")
);

-- CreateTable
CREATE TABLE "auto_pay_worker" (
    "restaurant_id" TEXT NOT NULL,
    "worker_user_id" TEXT NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auto_pay_worker_pkey" PRIMARY KEY ("restaurant_id","worker_user_id")
);

