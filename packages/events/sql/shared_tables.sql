-- Reference DDL for the shared event tables (docs/plan/schemas.md "Shared tables").
-- Services create these through their own Prisma migrations; this file is used by the
-- @mesero/events integration tests and documents the exact columns the package relies on.
CREATE TABLE IF NOT EXISTS outbox_event (
  id                text PRIMARY KEY,
  seq               bigserial NOT NULL UNIQUE,
  type              text NOT NULL,
  schema_version    integer NOT NULL DEFAULT 1,
  tenant_id         text,
  aggregate_id      text NOT NULL,
  aggregate_version integer NOT NULL,
  payload           jsonb NOT NULL,
  occurred_at       timestamptz(3) NOT NULL DEFAULT now(),
  published_at      timestamptz(3),
  attempts          integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS outbox_event_published_at_seq_idx ON outbox_event (published_at, seq);
CREATE INDEX IF NOT EXISTS outbox_event_aggregate_id_aggregate_version_idx ON outbox_event (aggregate_id, aggregate_version);

CREATE TABLE IF NOT EXISTS processed_event (
  event_id          text PRIMARY KEY,
  aggregate_id      text NOT NULL,
  aggregate_version integer NOT NULL,
  processed_at      timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS processed_event_aggregate_id_idx ON processed_event (aggregate_id);
