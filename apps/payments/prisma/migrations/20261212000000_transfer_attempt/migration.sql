-- T1303 (additive): the worker transfer's idempotency attempt. 0 keeps the original key `mesero:transfer:<id>`
-- (live code and in-flight transfers are unchanged); it is bumped only after Stripe rejects the transfer.
-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "transfer_attempt" INTEGER NOT NULL DEFAULT 0;
