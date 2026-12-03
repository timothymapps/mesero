-- 001_occupancy_constraints_manual — hand-written, from docs/plan/schemas.md §3 with one recorded change:
-- the exclusion also compares COALESCE(source_id, id) with <>, so blocks of the SAME shift may overlap
-- (moving a staffed shift reserves the new time while the old SHIFT block still exists; the old block is
-- deleted when the new reservation commits). Blocks without a source (plain reservations) use their own id,
-- which never equals another row's, so they conflict with every overlapping block of that person.
-- Needs btree_gist (infra/sql/00_extensions.sql) for `=` / `<>` on text in a GiST exclusion constraint.
ALTER TABLE occupancy_block ADD CONSTRAINT occupancy_time_valid CHECK (end_at > start_at);
ALTER TABLE occupancy_block ADD CONSTRAINT occupancy_no_overlap
  EXCLUDE USING gist (
    user_id WITH =,
    (COALESCE(source_id, id)) WITH <>,
    tstzrange(start_at, end_at, '[)') WITH &&
  )
  WHERE (kind IN ('SHIFT', 'RESERVED'));

-- Row shape per kind (additive to the spec). COALESCE(..., false): a CHECK that evaluates to NULL passes.
ALTER TABLE occupancy_block ADD CONSTRAINT occupancy_kind_shape CHECK (COALESCE(
  CASE kind
    WHEN 'RESERVED' THEN restaurant_id IS NOT NULL AND reservation_expires_at IS NOT NULL
    WHEN 'SHIFT' THEN restaurant_id IS NOT NULL AND source_id IS NOT NULL AND reservation_expires_at IS NULL
      AND replaces_block_id IS NULL
    WHEN 'IMPORTED_BUSY' THEN restaurant_id IS NULL AND reservation_expires_at IS NULL AND replaces_block_id IS NULL
  END, false)
);

ALTER TABLE availability_rule ADD CONSTRAINT availability_rule_shape CHECK (COALESCE(
  CASE kind
    WHEN 'WEEKLY' THEN weekday BETWEEN 0 AND 6
      AND start_minute BETWEEN 0 AND 1439 AND end_minute BETWEEN 1 AND 1440 AND start_minute < end_minute
      AND start_at IS NULL AND end_at IS NULL
    WHEN 'ONE_OFF' THEN start_at IS NOT NULL AND end_at IS NOT NULL AND end_at > start_at
      AND weekday IS NULL AND start_minute IS NULL AND end_minute IS NULL
  END, false)
);
