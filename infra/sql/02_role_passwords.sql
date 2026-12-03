-- Enable login for the service roles and set their passwords.
-- Run with psql, passing each password as a variable (never commit values, never paste them into chat):
--
--   psql "$OWNER_DIRECT_URL" \
--     -v core_pw="$CORE_DB_PASSWORD" -v workforce_pw="$WORKFORCE_DB_PASSWORD" \
--     -v calendar_pw="$CALENDAR_DB_PASSWORD" -v marketplace_pw="$MARKETPLACE_DB_PASSWORD" \
--     -v payments_pw="$PAYMENTS_DB_PASSWORD" -v notifications_pw="$NOTIFICATIONS_DB_PASSWORD" \
--     -f infra/sql/02_role_passwords.sql
--
-- Generate passwords with: node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
-- Use a different password per Neon branch/environment.

ALTER ROLE svc_core          LOGIN PASSWORD :'core_pw';
ALTER ROLE svc_workforce     LOGIN PASSWORD :'workforce_pw';
ALTER ROLE svc_calendar      LOGIN PASSWORD :'calendar_pw';
ALTER ROLE svc_marketplace   LOGIN PASSWORD :'marketplace_pw';
ALTER ROLE svc_payments      LOGIN PASSWORD :'payments_pw';
ALTER ROLE svc_notifications LOGIN PASSWORD :'notifications_pw';
