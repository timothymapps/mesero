-- T702 review: the SMS daily cap counts messages by when they were sent, not when they were created.
ALTER TABLE "delivery" ADD COLUMN "sent_at" TIMESTAMPTZ(3);

CREATE INDEX "delivery_user_id_channel_sent_at_idx" ON "delivery"("user_id", "channel", "sent_at");
