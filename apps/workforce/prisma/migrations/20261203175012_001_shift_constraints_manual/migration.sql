-- 001_shift_constraints_manual — hand-written, exactly as docs/plan/schemas.md §2.
-- Needs btree_gist (infra/sql/00_extensions.sql) for `staff_id WITH =` in a GiST exclusion constraint.
ALTER TABLE shift ADD CONSTRAINT shift_time_valid CHECK (end_at > start_at);
ALTER TABLE shift ADD CONSTRAINT shift_gig_has_rate CHECK (source <> 'GIG' OR hourly_rate_cents IS NOT NULL);
ALTER TABLE shift ADD CONSTRAINT shift_no_overlap
  EXCLUDE USING gist (staff_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
  WHERE (staff_id IS NOT NULL AND status <> 'CANCELLED');
