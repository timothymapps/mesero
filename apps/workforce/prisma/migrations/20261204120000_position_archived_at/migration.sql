-- T1000: positions are archived, never deleted (shifts reference them). Additive: live code ignores the column.
ALTER TABLE "position" ADD COLUMN "archived_at" TIMESTAMPTZ(3);
