-- 001_marketplace_manual — hand-written, from docs/plan/schemas.md §4, plus additive row-shape CHECKs (marked).
-- CHECKs that could evaluate to NULL only do so when an optional column is unset, which is meant to pass.
-- pg_trgm lives in `public` (infra/sql/00_extensions.sql); its operator class is schema-qualified because the
-- migration session's search_path is the service schema only.

-- Spec.
ALTER TABLE rating ADD CONSTRAINT rating_stars CHECK (stars BETWEEN 1 AND 5);
ALTER TABLE posting ADD CONSTRAINT posting_time_valid CHECK (end_at > start_at);
ALTER TABLE posting ADD CONSTRAINT posting_rate_positive CHECK (hourly_rate_cents > 0);
CREATE INDEX worker_profile_positions_gin ON worker_profile USING gin (positions);
CREATE INDEX worker_profile_towns_gin ON worker_profile USING gin (town_codes);
CREATE INDEX worker_profile_name_trgm ON worker_profile
  USING gin ((first_name || ' ' || coalesce(bio, '')) public.gin_trgm_ops);
-- At most one live (non-terminal) offer per worker per posting is enforced by unique(posting_id, worker_user_id).
-- At most one live match per shift (FAILED and CANCELLED free the shift for another match):
CREATE UNIQUE INDEX match_one_confirmed_per_shift ON match (shift_id)
  WHERE status IN ('RESERVING', 'CONFIRMED', 'COMPLETED', 'PAID');

-- Additive: offers.
ALTER TABLE offer ADD CONSTRAINT offer_rate_positive CHECK (hourly_rate_cents > 0);
-- An OFFER (restaurant → worker) never sits in APPLIED; an APPLICATION (worker → restaurant) never in OFFERED.
ALTER TABLE offer ADD CONSTRAINT offer_kind_status CHECK (
  (kind = 'OFFER' AND status <> 'APPLIED') OR (kind = 'APPLICATION' AND status <> 'OFFERED')
);
ALTER TABLE offer ADD CONSTRAINT offer_expiry_after_creation CHECK (expires_at > created_at);

-- Additive: matches. A match that was ever confirmed records when.
ALTER TABLE match ADD CONSTRAINT match_confirmed_at CHECK (
  status NOT IN ('CONFIRMED', 'COMPLETED', 'PAID') OR confirmed_at IS NOT NULL
);
ALTER TABLE match ADD CONSTRAINT match_completed_at CHECK (
  status NOT IN ('COMPLETED', 'PAID') OR completed_at IS NOT NULL
);

-- Additive: worker profile shape.
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_last_initial CHECK (char_length(last_initial) = 1);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_first_name CHECK (char_length(btrim(first_name)) BETWEEN 1 AND 60);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_days CHECK (preferred_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6]);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_max_hours CHECK (max_hours_per_week BETWEEN 1 AND 168);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_min_rate CHECK (min_hourly_cents > 0);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_min_shift CHECK (min_shift_minutes BETWEEN 1 AND 1440);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_max_shift CHECK (max_shift_minutes BETWEEN 1 AND 1440);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_shift_order CHECK (min_shift_minutes <= max_shift_minutes);
ALTER TABLE worker_profile ADD CONSTRAINT worker_profile_rating CHECK (
  rating_count >= 0 AND (rating_avg IS NULL OR rating_avg BETWEEN 1 AND 5)
);

-- Additive: restaurant read model.
ALTER TABLE restaurant_public ADD CONSTRAINT restaurant_public_rating CHECK (
  rating_count >= 0 AND (rating_avg IS NULL OR rating_avg BETWEEN 1 AND 5)
);

-- Additive: small enumerations kept as text in the spec.
ALTER TABLE block ADD CONSTRAINT block_blocked_by CHECK (blocked_by IN ('WORKER', 'RESTAURANT'));
ALTER TABLE recommendation ADD CONSTRAINT recommendation_mode CHECK (mode IN ('FILL_GAPS', 'PREFERENCES'));

-- Additive: a report names exactly one target.
ALTER TABLE report ADD CONSTRAINT report_one_target CHECK (num_nonnulls(target_user_id, target_restaurant_id) = 1);
