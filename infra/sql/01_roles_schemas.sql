-- One schema and one role per service. Run as the database owner (neondb_owner).
-- Idempotent: safe to re-run.
--
-- IMPORTANT (Neon): do NOT create these roles with the Neon console/API/MCP "create role".
-- Roles created that way become members of `neon_superuser`, which holds pg_read_all_data and
-- pg_write_all_data, and would see every schema. Roles created here with plain SQL do not.
--
-- Roles are created NOLOGIN. Passwords are set separately by 02_role_passwords.sql
-- (psql variables, never committed values).

DO $$
DECLARE
  svc text;
  other text;
  services text[] := ARRAY['core','workforce','calendar','marketplace','payments','notifications'];
BEGIN
  FOREACH svc IN ARRAY services LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'svc_' || svc) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', 'svc_' || svc);
    END IF;

    -- Let the owner act as the service role (needed to apply migrations as that role and for tests).
    EXECUTE format('GRANT %I TO CURRENT_USER WITH SET TRUE, INHERIT FALSE', 'svc_' || svc);

    EXECUTE format('CREATE SCHEMA IF NOT EXISTS %I AUTHORIZATION %I', svc, 'svc_' || svc);
    EXECUTE format('ALTER SCHEMA %I OWNER TO %I', svc, 'svc_' || svc);
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', svc);

    -- Extensions live in `public`; service roles may use their functions/operators but not create objects there.
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', 'svc_' || svc);
    EXECUTE format('ALTER ROLE %I SET search_path = %I, public', 'svc_' || svc, svc);
  END LOOP;

  -- Second pass (all schemas exist now): no access to the other service schemas.
  FOREACH svc IN ARRAY services LOOP
    FOREACH other IN ARRAY services LOOP
      IF other <> svc THEN
        EXECUTE format('REVOKE ALL ON SCHEMA %I FROM %I', other, 'svc_' || svc);
      END IF;
    END LOOP;
  END LOOP;

  REVOKE CREATE ON SCHEMA public FROM PUBLIC;
END $$;
