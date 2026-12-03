-- Run as the database owner (neondb_owner). Extensions are database-wide; service roles cannot create them.
-- Applied to Neon branch `dev` on 2026-12-03 (T003).
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- exclusion constraints on (id WITH =, range WITH &&)
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- marketplace text search
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_bytes / digest where needed
