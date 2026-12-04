# infra

Database bootstrap for the Mesero services. One Neon project (`soft-bar-66177962`, `aws-us-east-2`, Postgres 18), one database (`neondb`), **one schema and one role per service**.

| Service | Schema | Role |
|---|---|---|
| web (Core) | `core` | `svc_core` |
| workforce | `workforce` | `svc_workforce` |
| calendar | `calendar` | `svc_calendar` |
| marketplace | `marketplace` | `svc_marketplace` |
| payments | `payments` | `svc_payments` |
| notifications | `notifications` | `svc_notifications` |

## Apply (per Neon branch)
Run as the database owner (`neondb_owner`), in order:
1. `sql/00_extensions.sql` — `btree_gist`, `pg_trgm`, `pgcrypto`.
2. `sql/01_roles_schemas.sql` — creates the schemas and NOLOGIN roles; each role owns its schema and has no access to the others.
3. `sql/02_role_passwords.sql` — enables login and sets passwords from psql variables (see the header of the file).

Child Neon branches inherit roles, schemas and extensions from their parent, so a task branch created from `dev` needs nothing re-applied. **Passwords are per branch** in practice: Neon copies role password hashes to child branches, so rotate them on long-lived branches you share.

## Rules
- **Never create service roles through the Neon console, API or MCP.** Those roles join `neon_superuser`, which holds `pg_read_all_data`/`pg_write_all_data` and would break isolation.
- Each app connects only as its own role. `DATABASE_URL` = pooled host, `DIRECT_URL` = direct host, both with `?schema=<service>`. Prisma `datasource`:
  ```prisma
  datasource db {
    provider  = "postgresql"
    url       = env("DATABASE_URL")
    directUrl = env("DIRECT_URL")
  }
  ```
- Migrations for a service are applied **as that service's role**, so it owns its tables.
- Extensions live in `public`; roles have `USAGE` on `public` but cannot create objects there.

## Verification (T104)
As the owner: `SET ROLE svc_workforce; SELECT * FROM core.some_table;` → `permission denied for schema core`.

## Local Postgres (no Docker needed)
Any Postgres 16+ works. With the PostgreSQL binaries installed:
```bash
initdb -D <dir> -U postgres -A trust -E UTF8          # trust auth: local only
pg_ctl -D <dir> -o "-p 54329 -c listen_addresses=localhost" -l <dir>/pg.log start
psql -h localhost -p 54329 -U postgres -c "create database neondb" -c "create database core_shadow" -c "create database workforce_shadow" -c "create database calendar_shadow" -c "create database marketplace_shadow" -c "create database notifications_shadow" -c "create database payments_shadow" -c "create database events_test"
psql -h localhost -p 54329 -U postgres -d neondb -f sql/00_extensions.sql -f sql/01_roles_schemas.sql
psql -h localhost -p 54329 -U postgres -d neondb -v core_pw=… (one per service) -f sql/02_role_passwords.sql
psql -h localhost -p 54329 -U postgres -d core_shadow -f sql/00_extensions.sql
psql -h localhost -p 54329 -U postgres -d workforce_shadow -f sql/00_extensions.sql
psql -h localhost -p 54329 -U postgres -d calendar_shadow -f sql/00_extensions.sql
psql -h localhost -p 54329 -U postgres -d marketplace_shadow -f sql/00_extensions.sql
psql -h localhost -p 54329 -U postgres -d notifications_shadow -f sql/00_extensions.sql
psql -h localhost -p 54329 -U postgres -d payments_shadow -f sql/00_extensions.sql
psql -h localhost -p 54329 -U postgres -d events_test -f sql/00_extensions.sql   # test DB for *_TEST_DATABASE_URL (btree_gist needed by workforce, pg_trgm by marketplace)
```
Then in `apps/web`, `apps/workforce`, `apps/calendar`, `apps/marketplace`, `apps/notifications` and `apps/payments` (same steps; only web has a seed): copy `.env.example` to `.env` and `.env.local`, `pnpm db:migrate:dev`, `pnpm db:generate`, `pnpm db:seed`.
Prisma 7 notes: URLs live in `prisma.config.ts`; `migrate dev` no longer runs `generate` or the seed; the runtime client uses `@prisma/adapter-pg` with `schema: 'core'`.
