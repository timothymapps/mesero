# Mesero

Mesero is a staffing marketplace and scheduling tool for restaurants in Puerto Rico. Owners manage their own team and
schedule, and fill open hours with gig workers from a public board. Workers see their shifts, availability and
earnings. The UI is in Spanish (es-PR).

The repository is a pnpm and Turborepo monorepo. Each app is a Next.js 16 service with its own Prisma 7 schema,
stored in its own schema in one Postgres database. See [docs/architecture.md](docs/architecture.md) for how the
services fit together.

## Repository layout

| Path | Purpose |
|---|---|
| `apps/web` | Core and UI: sign-in (Google and phone OTP), restaurants, memberships, invites, billing. Port 3000. |
| `apps/workforce` | Shifts, positions, swaps and time off. Port 3002. |
| `apps/calendar` | Availability, ICS import and feed, occupancy reservations. Port 3003. |
| `apps/marketplace` | Worker profiles, postings, the public gig board, offers, matches and ratings. Port 3004. |
| `apps/payments` | Stripe Connect payouts, restaurant card charges and the ledger. Port 3005. |
| `apps/notifications` | Web push, SMS (Twilio or console), in-app and email delivery. Port 3006. |
| `packages/contracts` | Zod schemas for cross-service request, response and event shapes. |
| `packages/env` | Validated environment per service (`getEnv`). |
| `packages/events` | Transactional outbox, event bus and idempotent consumer. |
| `packages/service-auth` | ES256 service-to-service tokens. |
| `packages/matching` | Pure matching rules for marketplace recommendations. |
| `packages/pricing` | Pay and platform-fee quotes, in integer cents. |
| `packages/scheduler-ui` | In-house scheduler widget. |
| `packages/ui` | Shared UI components. |
| `packages/observability` | Logging and request tracing helpers. |
| `packages/deploy-config` | Vercel region and schedule config for each app. |
| `packages/config/*` | Shared ESLint, TypeScript and Vitest config. |
| `packages/smoke` | Minimal example package with one test. |
| `infra` | Database bootstrap SQL: extensions, schemas and service roles. |
| `docs` | Architecture, deployment, environment, payments and security docs. |

## Prerequisites

- Node.js 22 or later (`engines` in `package.json`).
- pnpm 9. The root `package.json` pins `pnpm@9.9.0`, so run `corepack enable` and pnpm picks that version.
- PostgreSQL 16 or later for local work. The app examples expect port `54329`. This repo does not ship a Docker
  file, so use a local install (`initdb`, `pg_ctl`, `psql`).
- A POSIX shell for the commands below. On Windows, Git Bash works.

## Run the web app locally

These steps start `apps/web` with its own database schema. Replace `<pgdata>` with any empty directory.

### 1. Install dependencies

```bash
pnpm install
```

The `postinstall` script in each app runs `prisma generate`.

### 2. Start a local Postgres on port 54329

```bash
initdb -D <pgdata> -U postgres -A trust -E UTF8
pg_ctl -D <pgdata> -o "-p 54329 -c listen_addresses=localhost" -l <pgdata>/pg.log start
export PGHOST=localhost PGPORT=54329 PGUSER=postgres
```

`-A trust` is for a local database only. Do not expose this server.

### 3. Create the databases, extensions and service roles

```bash
for db in neondb core_shadow workforce_shadow calendar_shadow marketplace_shadow notifications_shadow payments_shadow events_test; do
  psql -d postgres -c "CREATE DATABASE $db"
done

for db in core_shadow workforce_shadow calendar_shadow marketplace_shadow notifications_shadow payments_shadow events_test; do
  psql -d "$db" -f infra/sql/00_extensions.sql
done

psql -d neondb -f infra/sql/00_extensions.sql -f infra/sql/01_roles_schemas.sql

psql -d neondb \
  -v core_pw=localdev -v workforce_pw=localdev -v calendar_pw=localdev \
  -v marketplace_pw=localdev -v payments_pw=localdev -v notifications_pw=localdev \
  -f infra/sql/02_role_passwords.sql
```

`localdev` is a throwaway password for this machine. The other apps' `.env.example` files already use it; the web
example has `CHANGE_ME` (step 4). Do not reuse it
anywhere else. The scripts are in `infra/sql`; see [infra/README.md](infra/README.md) for the table of schemas
and roles.

### 4. Create the web env files

```bash
cp apps/web/.env.example apps/web/.env
cp apps/web/.env.example apps/web/.env.local
```

Prisma (`prisma.config.ts`) reads `.env`; Next.js reads `.env` and lets `.env.local` override it. Keeping both
identical avoids surprises. Both files are git-ignored. Then edit
`apps/web/.env.local` and `apps/web/.env`:

| Variable | What to set |
|---|---|
| `DATABASE_URL`, `DIRECT_URL` | Replace `CHANGE_ME` with `localdev`. Keep the `?schema=core` suffix. |
| `BETTER_AUTH_SECRET` | Random value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `CRON_SECRET` | Another random value, made the same way. |
| `SERVICE_JWT_PRIVATE_KEY` | Run `pnpm --filter @mesero/service-auth gen-keys`. Copy only the first (private key) block. Put it on one line in double quotes, with `\n` between lines. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Real OAuth client values for Google sign-in (see below). Placeholders boot the app but Google sign-in will fail. |
| `SMS_PROVIDER` | Keep `console`. The one-time code is printed in the web server log. |
| `STRIPE_*` | Placeholders boot the app. Checkout needs real Stripe test-mode keys. Never use live keys. |

Google sign-in: create an OAuth client in Google Cloud Console with the redirect URI
`http://localhost:3000/api/auth/callback/google`. That is the Better Auth default callback path.

Leave `DIRECT_URL` and `SHADOW_DATABASE_URL` as they are. `SHADOW_DATABASE_URL` is used only by local
`prisma migrate dev`.

### 5. Apply the migrations and seed

```bash
pnpm --filter @mesero/web db:migrate:dev
pnpm --filter @mesero/web db:seed
```

The seed creates fake owners and workers with `+1787555xxxx` phone numbers. It refuses to run when
`NODE_ENV` or `VERCEL_ENV` is `production`.

### 6. Start the app

```bash
pnpm --filter @mesero/web dev
```

Open <http://localhost:3000> and go to `/login`. For phone sign-in, enter a `+1` number. The code appears in the
terminal running the web app.

## Run the other services

Each service needs the same steps as the web app. Use its own `.env.example` (see [docs/env.md](docs/env.md)).

```bash
for app in workforce calendar marketplace payments notifications; do
  cp apps/$app/.env.example apps/$app/.env
  cp apps/$app/.env.example apps/$app/.env.local
  pnpm --filter @mesero/$app db:migrate:dev
done
pnpm --filter @mesero/workforce dev   # then start the other apps, each in its own terminal
```

| App | Dev command | Port |
|---|---|---|
| web | `pnpm --filter @mesero/web dev` | 3000 |
| workforce | `pnpm --filter @mesero/workforce dev` | 3002 |
| calendar | `pnpm --filter @mesero/calendar dev` | 3003 |
| marketplace | `pnpm --filter @mesero/marketplace dev` | 3004 |
| payments | `pnpm --filter @mesero/payments dev` | 3005 |
| notifications | `pnpm --filter @mesero/notifications dev` | 3006 |

Notes:

- Service-to-service calls need matching keys. Each caller signs with its `SERVICE_JWT_PRIVATE_KEY`, and each
  callee lists the caller's public key in `SERVICE_PUBLIC_KEYS`. See
  [packages/service-auth/README.md](packages/service-auth/README.md).
- `EVENT_BUS=memory` (the default in the examples) delivers events only inside one process. Events between
  separate services need `EVENT_BUS=qstash` and the `QSTASH_*` variables.
- Outbox events are published when the drain route runs. Call it with the cron secret:
  `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/internal/outbox/drain`.
- `pnpm dev` at the root runs `turbo run dev`, which starts all six apps. Each one needs its env file first.

## Commands

Root scripts (from `package.json` and `turbo.json`):

| Command | What it does |
|---|---|
| `pnpm install` | Install the workspace. |
| `pnpm dev` | `turbo run dev` for every app (long-running). |
| `pnpm build` | `turbo run build` (Next.js builds; the `dist/` output is listed in `turbo.json`). |
| `pnpm lint` | `turbo run lint` (ESLint per package). |
| `pnpm typecheck` | `turbo run typecheck` (`tsc --noEmit`). |
| `pnpm test` | `turbo run test` (Vitest per package; the web app also has `test:e2e`). |
| `pnpm turbo run lint test typecheck` | The same three checks CI runs, in one pass. |

Per app, with `pnpm --filter @mesero/<app> <script>`:

| Script | Apps | Purpose |
|---|---|---|
| `dev`, `build`, `start` | all six | Next.js dev server, production build, start. |
| `db:generate` | all six | `prisma generate`. |
| `db:migrate:dev` | all six | Local migrations (uses `SHADOW_DATABASE_URL`). |
| `db:migrate:deploy` | all six | Apply migrations (release job). |
| `db:seed` | web | Fake dev data. |
| `db:studio` | web | Prisma Studio. |
| `test:e2e` | web | Playwright. |

### Database tests

Tests that touch Postgres read these variables, which are passed through by `turbo.json`:

`CORE_TEST_DATABASE_URL`, `EVENTS_TEST_DATABASE_URL`, `WORKFORCE_TEST_DATABASE_URL`, `CALENDAR_TEST_DATABASE_URL`,
`MARKETPLACE_TEST_DATABASE_URL`, `NOTIFICATIONS_TEST_DATABASE_URL`, `PAYMENTS_TEST_DATABASE_URL`.

Point each at a scratch database where your user can `CREATE SCHEMA`, for example `events_test` from step 3. Without
them, DB tests are skipped locally and fail under `CI=true`. CI runs `pnpm turbo run lint test`, then
`typecheck`, then `next build` for each app, against a Postgres 16 service.

## Documentation

- [docs/architecture.md](docs/architecture.md): services, request flow, events, data ownership.
- [docs/env.md](docs/env.md): every environment variable and which app reads it. Names only.
- [docs/plan/env.md](docs/plan/env.md): meanings and defaults, including the product switches.
- [docs/deploy.md](docs/deploy.md): Vercel projects, schedules, migrations and rate limits.
- [docs/payments.md](docs/payments.md): payments design and open decisions.
- [docs/security-review.md](docs/security-review.md): security review and open follow-ups.
- [docs/marketplace-matching.md](docs/marketplace-matching.md) and [docs/marketplace-search.md](docs/marketplace-search.md).
- [docs/plan/](docs/plan/): API, schema and scheduler design notes.
- [infra/README.md](infra/README.md): database roles, schemas and local Postgres.
- `packages/*/README.md`: one README per shared package.
