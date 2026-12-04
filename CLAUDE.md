# CLAUDE.md

Guidance for Claude Code (claude.ai/code) in this repository.

## Project

Mesero: a staffing marketplace and scheduling tool for restaurants in Puerto Rico. The UI is in Spanish (es-PR); code,
comments and docs are in English. Owners run their team's schedule and fill gaps with gig workers from a public board.
Business rules that shape the code: pay is per hour, set by the owner; tips are outside the app; the platform fee and
the subscription are built but off (`PLATFORM_FEE_ENABLED=false`, `SUBSCRIPTION_REQUIRED=false`); no background
checks; the scheduler widget is in-house (Mobiscroll was dropped).

Start with `README.md` (local setup), `docs/architecture.md`, and the app READMEs. The migration plan and its progress
are in `MIGRATION_PLAN.md` and `MIGRATION_STATE.md`.

## Layout

pnpm 9 + Turborepo monorepo, Node 22.

- `apps/web` (3000): UI and Core: Better Auth (Google + phone OTP), users, restaurants, memberships, invites, contact
  grants, billing. Server Components and Server Actions; it calls the other services with service tokens.
- `apps/workforce` (3002), `apps/calendar` (3003), `apps/marketplace` (3004), `apps/payments` (3005),
  `apps/notifications` (3006): API-only Next.js 16 services.
- `packages/`: `contracts` (Zod API and event schemas), `env` (validated config per service), `events` (outbox,
  bus, `consumeOnce`, ingest/drain routes), `service-auth` (ES256 tokens), `matching`, `pricing`, `scheduler-ui`,
  `ui`, `observability`, `deploy-config` (every app's `vercel.ts`), `config/*` (eslint, tsconfig, vitest).
- `tests/acceptance`: guards that every Appendix E row has a named test, plus the E25 secrets scan.
- `infra/sql`: extensions, schemas and service roles. `docs/`: architecture, deploy, env (generated), payments,
  security review, go-live checklist.

## Commands

```bash
pnpm install                                   # postinstall runs prisma generate per app
pnpm --filter @mesero/web dev                  # one app; see README for the others
pnpm turbo run lint test typecheck             # what CI runs (plus next build per app)
pnpm --filter @mesero/<app> exec next build    # then: git checkout apps/*/next-env.d.ts
pnpm --filter @mesero/<app> db:migrate:dev     # local migrations (uses SHADOW_DATABASE_URL)
pnpm --filter @mesero/web test:e2e             # Playwright (scheduler suite, uses installed Chrome)
UPDATE_ENV_DOC=1 pnpm --filter @mesero/deploy-config test   # regenerate docs/env.md
```

DB tests need `*_TEST_DATABASE_URL` (`EVENTS_`, `CORE_`, `WORKFORCE_`, `CALENDAR_`, `MARKETPLACE_`, `NOTIFICATIONS_`,
`PAYMENTS_`); one scratch database works for all (each test file creates its own schema). Without them DB tests skip
locally and fail under `CI=1`. Local Postgres setup: `README.md` and `infra/README.md`.

To check that a schema and its migrations agree, override `DIRECT_URL` (prisma.config.ts reads it):
`DIRECT_URL=<scratch db>?schema=<svc> SHADOW_DATABASE_URL=<shadow db> pnpm exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`
should print "This is an empty migration."

## Conventions

- **Service routes**: `route([scopes], handler)` from each app's `src/lib/http.ts` (wraps `withServiceAuth`); the
  handler gets `actor: { userId, tenantId }`. Compare `tenantId` with the resource's `restaurantId` on every read and
  write. Internal routes use `hasCronSecret`, `eventsIngestRoute` (QStash signature) or `outboxDrainRoute`.
- **Server Actions** (web) re-check `requireUser` / `requireMembership` in every exported action. `proxy.ts` only
  redirects; it grants nothing.
- **Events**: write the change and `enqueue(...)` the outbox row in one transaction; consumers use `consumeOnce`
  (dedupe by event id, skip stale aggregate versions). Payloads are defined in `packages/contracts/src/events.ts`.
- **Contracts**: every cross-service request, response and event is a Zod schema in `@mesero/contracts`; responses go
  through `respond(Dto, ...)`.
- **Env**: read config through `@mesero/env` (`getEnv(service)`), never `process.env`, except `vercel.ts`.
- **Money**: integer cents; pay math in `packages/pricing`; payments ledger is double-entry (`docs/payments.md`).
- **Tests**: Vitest everywhere; acceptance rows are named `E<n>` in test titles (the guard in `tests/acceptance`
  fails if a row loses its test).
- `apps/web/AGENTS.md`: this Next.js version differs from older ones; read `node_modules/next/dist/docs/` before
  changing framework code.

## Rules

- **Phone numbers are private.** The only path that returns another user's phone is `revealPhone`
  (`apps/web/src/server/authz`): active owner + live contact grant, logged in `ContactAccessLog`. No other DTO,
  event (except `core.user.phone_verified`, routed to notifications only) or log line may carry a phone.
- **Secrets**: never print, log or commit them. `.env*` files are git-ignored; examples hold fakes only.
- **Database roles**: create service roles only with `infra/sql`, never through the Neon console, API or MCP (those
  roles join `neon_superuser` and break schema isolation). No destructive SQL on shared databases without asking.
- **Stripe**: test mode only. Live keys are refused unless `STRIPE_LIVE_MODE_ALLOWED=true`, which needs the G6
  sign-off in `docs/go-live.md`.
- **Migrations** run in the release workflow (`.github/workflows/release.yml`), never in the Vercel build, and must be
  backward compatible with the code that is live.
- `ANALYSIS.md` is a local write-up: keep it untracked. Do not commit `session.json` or `sessionYahdiel.json`.
- Git: work on a branch off `migration/main`; do not push or rewrite history unless asked.

## Gotchas

- `next build` rewrites `apps/*/next-env.d.ts`; restore it before committing.
- `git grep` exits 1 when nothing matches; scripts that call it must treat that as "no match".
- Windows: `git worktree remove` can fail on locked `node_modules`; delete the folder and run `git worktree prune`.
- `vercel.ts` imports `packages/deploy-config/src/schedules.ts` by relative path with the `.ts` extension (it is
  loaded by plain Node at build time).
