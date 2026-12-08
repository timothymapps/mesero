# MIGRATION_PLAN.md — Mesero → stateless, service-based Puerto Rico hospitality marketplace

> **For:** an **Opus orchestrator** that launches **Haiku subagents**. Execution is **in the future**, possibly **starting from zero** (fresh machine, no accounts). Nothing here has been executed yet.
> **Written:** 2026-12-02 (updated 2026-12-03 after the Neon project was connected).
> **Reasoning and diagrams:** `ANALYSIS.md` (Part 4 wins over older parts).
> **Detailed specs (authoritative, read them before the tasks that cite them):**
> | File | Holds |
> |---|---|
> | `docs/plan/schemas.md` | Prisma models for every service, constraints, manual SQL |
> | `docs/plan/api.md` | REST endpoints, DTOs, error codes, scopes |
> | `docs/plan/env.md` | Every environment variable, product switches, fee formula, Neon facts |
> | `docs/plan/scheduler.md` | Replacement for the expired Mobiscroll scheduler |
> If a spec file and a task card disagree, the **spec file wins**; fix the card and tell the human.

---

## 0. Orchestrator protocol

### 0.1 Who does what
| Tag | Executor | Use for |
|---|---|---|
| `OPUS` | The orchestrator itself (or an Opus subagent) | Security, auth, money, database constraints, state machines, contracts, review of anything above |
| `HAIKU` | A Haiku subagent, one task at a time | Mechanical, fully specified work |
| `HUMAN` | **Stop and ask the user** | Accounts, secrets, spend, legal, destructive git operations, go-live |

Tasks tagged `HAIKU*` (with an asterisk) are Haiku tasks whose diff the orchestrator **must read in full** before merging (auth, money, SQL, privacy).

### 0.2 Loop
1. State lives in `MIGRATION_STATE.md` (repo root): one row per task `id | status todo/doing/review/done/blocked | branch | executor | commit | notes`, plus a **decisions log** and **installed versions**. After any crash or context reset, resume from it.
2. Pick tasks whose `Depends on` are all `done`. Parallel tasks must not touch the same files; run at most **4** Haiku agents at once.
3. For each Haiku task: `git worktree add ../wt-<id> -b plan/<id> migration/main`, launch the agent (model `haiku`) with the **brief** (0.4) + the card verbatim. If the task needs a database, create a Neon branch `dev-<id>` from `dev` and pass **only that branch's URL**.
4. **Never trust a self-report.** Run every `Verify` command yourself in the worktree. Read `git diff --stat`; read the whole diff for `HAIKU*` and `OPUS` tasks. Reject and re-brief on any deviation (files outside the card, new dependencies, `console.log` of user data, secrets).
5. Merge to `migration/main` (no force-push). Run `pnpm turbo run lint typecheck test` on the integration branch after every merge. Red → fix or revert before anything else.
6. Delete the worktree and the Neon task branch. Update `MIGRATION_STATE.md`.
7. At each milestone gate: run the gate checks, write a 10-line summary to the human, and wait if the gate lists a `HUMAN` item.

### 0.3 Hard rules (every agent)
- **Secrets:** never print, log, commit or paste secrets, tokens or connection strings. `.env*` files stay git-ignored (`.env.example` holds fake values only). Subagents get a **dev-branch** database URL only.
- **Git:** work only on `plan/*` and `migration/main`. Never push, open PRs, rewrite history, or touch `main` unless the human says so.
- **Money:** Stripe **test mode only**. Code must refuse an `sk_live_` key unless `STRIPE_LIVE_MODE_ALLOWED=true` (set only after gate G6).
- **Scope:** touch only the files the card lists. Need more → ask the orchestrator.
- **No guessing platform facts.** Before writing code against Next.js, Better Auth, Prisma, Stripe, Neon, Vercel, `@dnd-kit` or any library, read the **installed** version's docs (`node_modules/<pkg>/docs`, README, or the official docs site). Record versions in `MIGRATION_STATE.md`.
- **Windows host:** Windows 11. Use cross-platform package scripts; forward slashes in configs; no bash-only syntax inside `package.json`.
- **Language:** all user-visible text is **Spanish (es-PR)**, via a dictionary (`packages/ui/src/i18n/es-PR.ts`), never inline in components. Code, comments, commits and docs are English.
- **Privacy by construction:** a phone number may exist only in `core` (and the single sanctioned `notifications.sms_contact` copy). Any DTO, event, log line or search result containing a phone is a **blocking defect**.

### 0.4 Haiku brief template
```
You are implementing ONE task in the Mesero monorepo. Work only inside this git worktree.
Facts: pnpm + Turborepo monorepo; TypeScript; Next.js App Router; Prisma on Postgres; Zod validates every boundary; UI text is Spanish (es-PR) from a dictionary.
Rules: (1) touch only the files listed in the card; (2) add no dependency unless the card says so; (3) never print or commit secrets;
(4) do not push or change git history; (5) read the installed library docs before using an API, do not guess;
(6) if the card is ambiguous or a command fails twice, STOP and report; (7) write the tests the card asks for.
Final reply, exactly:
STATUS: DONE | BLOCKED
FILES CHANGED: <list>
COMMANDS RUN: <command → PASS/FAIL>
ASSUMPTIONS: <list or none>
QUESTIONS: <list or none>
TASK CARD:
<card>
```

### 0.5 Standard commands (valid after T100)
```bash
pnpm install
pnpm turbo run lint typecheck test build
pnpm --filter <workspace> test
pnpm --filter <workspace> exec prisma validate
pnpm --filter <workspace> exec prisma migrate dev --name <name>      # dev branch only
```

### 0.6 Neon branch policy
Project **`soft-bar-66177962`** (name `mesero`, org owner Timothy), region **`aws-us-east-2`**, **Postgres 18**, database `neondb`, default branch **`production`** (`br-super-bar-beraqq6j`, currently empty). **Do not develop on `production`.**
- T003 creates a long-lived branch **`dev`** from `production`. Every task branch is created from `dev` and deleted after the merge. Parent `dev` receives migrations only through the orchestrator.
- Pooled host → `DATABASE_URL`; direct host → `DIRECT_URL`. Snapshot before risky migrations. (Verified 2026-12-03: `btree_gist` 1.8, `pg_trgm` 1.6, `pgcrypto`, `citext` are *available* but **not yet installed**; installing is task T003.)
- Region `aws-us-east-2` supports Neon Functions/Storage; we do not use them in this plan (Vercel hosts compute). Keep Vercel Functions in **`iad1`** (Washington DC, closest to us-east-2).

---

## 1. Goal, scope and locked decisions

**Product.** Restaurants in Puerto Rico schedule staff, post open shifts ("gaps"), search for workers and hire; workers state one availability, share it with chosen restaurants, get recommendations and per-shift gigs, and are paid through the platform. Hiring is **mutual**, Uber-style. The system prevents double-booking across restaurants. Phone numbers are visible **only to a restaurant's owner**, only after a mutual hire or confirmed booking.

| Topic | Decision |
|---|---|
| Hosting | All services on **Vercel** (Node runtime, Fluid Compute). Neon = Postgres only. Scheduled work uses **Vercel Schedules** (the successor to Cron Jobs; confirm the installed CLI/docs). |
| Auth | **Self-managed Better Auth** in `apps/web`: Google + phone-first sign-up (SMS code). Managed Neon Auth is **not** used (its phone plugin cannot sign up by phone). No Instagram, no Facebook. Authorization is re-read from the DB on every request. |
| Statelessness | No in-memory state, sockets or custom server. Compute holds no state between requests. |
| API | Server Components + Server Actions inside `apps/web`; **REST + Zod** between services; **no tRPC**. |
| Types | Prisma types stay inside a service; **Zod DTOs in `packages/contracts`** cross boundaries and are parsed on output. |
| Events | Transactional outbox, at-least-once, idempotent consumers, version checks, bus behind an `EventBus` interface (QStash first; Vercel Queues is a candidate to swap in). |
| Time | UTC `timestamptz`; restaurant IANA zone (default `America/Puerto_Rico`). |
| Work types | Permanent staff **and** per-shift gigs. |
| **Pay (gigs)** | **Hourly rate set by the restaurant owner** per posting. Pay = rate × confirmed minutes ÷ 60. |
| **Tips** | **Tipping happens outside the app** (the app never handles tips). Each restaurant declares a **tip policy** — `POOLED` (pozo común), `INDIVIDUAL`, or `NONE` — plus an optional ≤ 280-char note. It is **public** on the gig board and every posting so workers can compare. Tips are part of a server's compensation, so the policy is shown next to the hourly rate. |
| **Platform fee** | Charged to the **restaurant**, **off for now**. Controlled by `PLATFORM_FEE_ENABLED` (default `false`) and `PLATFORM_FEE_BPS/MIN/MAX`. While off, the fee is exactly 0 and no fee UI appears. |
| **Subscription** | The restaurant SaaS subscription (Stripe) is **built but off**: `SUBSCRIPTION_REQUIRED=false` (default) means full access and no seat limits, to grow supply fast. |
| Hours | Scheduled hours only. No clock-in, no overtime math, no pay rates for permanent staff. |
| Contact visibility | Owner only, via `ContactGrant`; every reveal logged. Managers and staff never see phones. |
| Calendar input | One-off `.ics` upload (Google/Apple export). Store only busy ranges. No URL fetching. |
| Recommendations | Two-sided, rule-based, explainable. Restaurants: fill gaps. Workers: stated preferences. |
| Verification | **No background checks** in v1. A verified phone is the only identity signal. |
| Legal | One-time Terms of Service + Privacy Policy rewrite (human + counsel review, gate G4). |
| Scheduler UI | **Mobiscroll is dropped (licence expired). Rebuild in-house** — `docs/plan/scheduler.md`. |
| Chat | Dropped. |
| Data | No production data. Old Prisma migrations are archived; every service gets a fresh baseline. |
| Brand | Code name `mesero`. Final brand/domain is gate G7; keep it in one constant. |

## 2. Human gates

| Gate | When | Needed from the human |
|---|---|---|
| **G0** | start | Install prerequisites (§3). Create the accounts in the checklist. Confirm the GitHub Project import (T004). |
| **G1** | before M1 | **Rotate every credential that ever touched the repo or logs**: Google OAuth secret, Stripe keys, `NEXTAUTH_SECRET`, Facebook secret, and the **Mobiscroll npm token that is committed in `.npmrc`** (it is tracked in git; the licence is expired but the token is still a leaked credential). Decide whether to purge `session.json` and `.npmrc` from git history (destructive, coordinate; the repo is hosted at `github.com/timothymapps/mesero`). |
| **G2** | M0 | Neon: already signed in via MCP. Confirm the plan/limits (history retention is 1 day; raise if wanted). |
| **G3** | M2 | Google OAuth client; SMS provider (Twilio Verify) with a **spend cap**; US sender registration (A2P 10DLC or toll-free verification); QStash account; Vercel team + projects; domain. |
| **G4** | M2 | Approve the rewritten Terms and Privacy (covers phone numbers, availability, calendar data, ratings, payouts, tipping policy disclosure). |
| **G5** | before real users in M6 | Counsel decides worker classification (contractor vs employee, Puerto Rico rules), minimum rates for tipped work, and what the platform may promise. Human sets `MIN_HOURLY_RATE_CENTS`. |
| **G6** | before any live Stripe key | Counsel + approval; Stripe Connect enabled for the account; confirm who is merchant of record; decide the failed-charge policy (§M8). |
| **G7** | before go-live | Brand, domain, support email, legal entity, production Neon plan, backups. |

## 3. Starting from zero (prerequisites)

Install: Git; Node.js **22 LTS or newer** (check the version Vercel offers); `corepack enable` then `corepack prepare pnpm@latest --activate`; Docker Desktop (optional, local Postgres); GitHub CLI `gh` (with scopes `repo` and `project`: `gh auth refresh -s project`); Vercel CLI; Neon CLI (`npm i -g neon`, then `neon login`); Stripe CLI; Claude Code with the Neon, Vercel and GitHub MCP plugins authorised. *(As of 2026-12-03 `gh` is not installed and the GitHub MCP returns "Authorization header is badly formatted" — re-authorise it.)*

Accounts (G0/G3): GitHub (exists), Neon (exists), Vercel, Google Cloud (OAuth client), Twilio, Stripe (test mode), Upstash (QStash), a domain registrar.

Repo state at start: Next 14 pages router, tRPC beta over WebSocket, NextAuth v4, Prisma/Postgres, Stripe subscriptions, Mobiscroll scheduler on fixtures. About 5% of the target exists. See `CLAUDE.md`.

---

# MILESTONES AND TASK CARDS

Card fields: **Depends on · Files · Steps · Acceptance · Verify**. IDs are stable; the GitHub Project import (T004) uses them. Heading format is machine-read: `### T### · TAG · Title`.

## M0 — Preparation

### T000 · HUMAN · Prerequisites and accounts
- **Depends on:** —
- **Steps:** complete §3 install list; do G0; run G1 (rotate secrets; decide on history purge).
- **Acceptance:** `node -v`, `pnpm -v`, `gh auth status` (with `project` scope), `vercel whoami`, `neon projects list` all succeed; G1 recorded in `MIGRATION_STATE.md` as done.

### T001 · OPUS · Integration branch, state file, baseline
- **Depends on:** T000
- **Files:** `MIGRATION_STATE.md`
- **Steps:** create `migration/main` from `main`. Create the state file (table, decisions log, versions). Run the legacy `pnpm install && pnpm lint && pnpm build` once and record results (baseline, not regressions). Note that `pnpm install` may fail because the Mobiscroll registry token is expired — record it; T002 removes the dependency.
- **Acceptance:** branch + file committed.

### T002 · HAIKU* · Close legacy security holes and drop Mobiscroll
- **Depends on:** T001
- **Files:** `src/server/routers/_app.ts`, `src/server/routers/user/signIn.ts` (delete), `src/controllers/Session.Controller.ts` (delete if unused), `src/pages/api/auth/[...nextauth].ts`, `src/server/routers/restaurant.ts`, `src/server/routers/menuItems.ts`, `src/pages/dashboard/employee.tsx`, `.gitignore`, `.npmrc`, `package.json`, `src/components/Mobiscroll/**`, `src/pages/**` that imports Mobiscroll.
- **Steps:**
  1. Delete the public `signIn.createUser` procedure and unregister it.
  2. In `[...nextauth].ts`: remove every `console.log` that prints env vars, user, account, profile or credentials; remove the `fs.writeFileSync('sessionYahdiel.json', …)` block and imports; set `debug: false`.
  3. `restaurant.addRestaurant`: take the owner from `ctx.user.id`, delete `userId` from the input schema.
  4. `addMenuItem`, `addRestaurantImage`: change `publicProcedure` → `authedProcedure` (`// TODO(M2): ownership check`).
  5. `employee.tsx`: remove the `<pre>` blocks that print session JSON.
  6. `git rm --cached session.json`; add `session.json` and `sessionYahdiel.json` to `.gitignore`.
  7. **Mobiscroll:** remove the `@mobiscroll/react` dependency from `package.json`, delete the `@mobiscroll:registry` and `_authToken` lines from `.npmrc` (keep `enable-pre-post-scripts=true`), delete `src/components/Mobiscroll/**` and every import of it (replace the schedule page body with a placeholder `<p>Horario próximamente</p>`; the real scheduler arrives in M5).
  8. Do **not** rewrite git history.
- **Acceptance:** `grep -R "createUser" src` shows only the NextAuth adapter event; `grep -Ri "mobiscroll" . --exclude-dir=node_modules --exclude-dir=.git` finds nothing outside docs; `git ls-files | grep -i session` is empty; `pnpm install` succeeds without the Mobiscroll token.
- **Verify:** `pnpm install && pnpm lint && pnpm build` (must reach the baseline result or better). **Orchestrator reads the full diff.**

### T003 · OPUS · Neon `dev` branch, extensions, roles (verification)
- **Depends on:** T001
- **Steps:** with the Neon MCP (or CLI): create branch `dev` from `production`. On `dev` run `CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS pgcrypto;`. Then run T104's SQL (roles and schemas) on `dev` once T104 exists. Record the branch id in the state file.
- **Acceptance:** `select extname from pg_extension` lists the three; an exclusion-constraint smoke test (`CREATE TABLE t(id int, r tstzrange, EXCLUDE USING gist (id WITH =, r WITH &&))`, two overlapping inserts, second fails with `23P01`; drop table) passes on `dev`.
- **If `btree_gist` cannot be installed: STOP** and ask the human (fallback would be advisory locks + serializable transactions — an Opus design change).

### T004 · HUMAN · Import the plan into the GitHub Project
- **Depends on:** T000 (`gh` with `project` scope)
- **Target:** `https://github.com/users/timothymapps/projects/1` (view 2).
- **Steps:** run `pwsh scripts/plan-to-github-project.ps1 -Owner timothymapps -Project 1 -DryRun` and review the list; then run without `-DryRun`. The script reads the `### T### · TAG · Title` headings of this file and creates one draft item per task with the card text as the body. It does not create issues in the repo and skips titles that already exist.
- **Acceptance:** the Project shows every task; milestone and executor appear in the item title (`[M2][OPUS] T205 …`).

## M1 — Foundation

### T100 · HAIKU · Monorepo scaffold; move the legacy app
- **Depends on:** T002
- **Files:** root `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.npmrc`, `apps/web/**` (moved)
- **Steps:** workspace globs `apps/*`, `packages/*`. `git mv` every legacy app file/dir (`src`, `prisma`, `public`, `test`, `next.config.js`, `tailwind.config.ts`, `postcss.config.js`, `tsconfig*.json`, `playwright.config.ts`, `types`, `render.yaml`) into `apps/web/` (history preserved). Keep repo-wide files at the root (`README.md`, docs, `.github`, `.gitignore`, `.idea`, `.vscode`). Rename the package `@mesero/web`. Root scripts `dev`, `build`, `lint`, `typecheck`, `test` via `turbo run`. Pin `packageManager` in the root `package.json`.
- **Verify:** `pnpm install`; `pnpm --filter @mesero/web build` equals the T001 baseline.

### T101 · HAIKU · Shared config packages
- **Depends on:** T100
- **Files:** `packages/config/{eslint,tsconfig,vitest}/**`
- **Steps:** strict base tsconfig (`strict`, `noUncheckedIndexedAccess`), Next preset, library preset; ESLint config for the installed ESLint major; Vitest base config. Do not switch `apps/web` to strict yet.
- **Verify:** `pnpm turbo run typecheck`.

### T102 · OPUS · `packages/contracts` v1
- **Depends on:** T101
- **Files:** `packages/contracts/**`
- **Steps:** Zod schemas for everything in `docs/plan/api.md` (DTOs, request bodies, error shape, pagination), the event envelope and every event payload in Appendix B, enums (`Role`, `MembershipStatus`, `Engagement`, `TipPolicy`, `PositionCode`, `ShiftStatus`, `OfferStatus`, `MatchStatus`, …), `municipios.ts` (port from `src/constants/municipios.ts`), Spanish labels for enums, `parseOut(schema, value)` (strict output parse that strips unknown keys). Export `z.infer` types.
- **Verify:** `pnpm --filter @mesero/contracts test`: every schema accepts a valid sample and rejects an invalid one; **a test walks every exported response schema and fails if any key matches `/phone/i` except `ContactRevealDto`**; a test proves enum parity with `docs/plan/schemas.md` values.

### T103 · OPUS · `packages/service-auth`
- **Depends on:** T101
- **Steps:** with `jose`: `signServiceToken({iss,aud,sub,tenant?,scope[],ttlSeconds})` (ES256, default 90 s, hard max 120 s); `verifyServiceToken(token,{aud,requiredScopes,trustedKeys})` where keys come from `SERVICE_PUBLIC_KEYS`. Reject: wrong `aud`, expired, unknown `iss`, missing scope, any `alg` other than ES256, `none`. `withServiceAuth(handler,{scopes})` for Next route handlers, injecting `{userId, tenantId, scopes, callerService}`. `scripts/gen-service-keys.mjs` prints a keypair and never writes it.
- **Verify:** tests for every rejection path and the happy path.

### T104 · OPUS · SQL bootstrap and per-app Prisma convention
- **Depends on:** T003
- **Files:** `infra/sql/00_extensions.sql`, `infra/sql/01_roles_schemas.sql`, `infra/README.md`, each app's `.env.example`
- **Steps:** schemas `core, workforce, calendar, marketplace, payments, notifications`; one role per schema with `USAGE, CREATE` on its schema only and `REVOKE ALL` on the others; passwords via psql variables, never in the file. Each app's `datasource` uses `url=env("DATABASE_URL")`, `directUrl=env("DIRECT_URL")` with `?schema=<service>`.
- **Verify:** run on `dev`; as role `workforce`, `select * from core."user"` is denied.

### T105 · OPUS · `packages/events` (outbox, bus, consumer)
- **Depends on:** T102, T104
- **Steps:** `enqueue(tx,event)`; `EventBus` interface with `QStashBus` (publish, verify signatures) and `InMemoryBus`; `drainOutbox({prisma,bus,batch})` ordered per aggregate; `consumeOnce(prisma,event,handler)` using `ProcessedEvent` and ignoring non-newer `aggregateVersion`; a Next route helper `outboxDrainRoute()` guarded by `CRON_SECRET`.
- **Verify:** tests: duplicate delivery, out-of-order, bus failure then drain, concurrent drains (no double publish).

### T106 · HAIKU · CI
- **Depends on:** T101
- **Files:** `.github/workflows/ci.yml` (replaces `main.yml`), `vitest.workspace.ts`
- **Steps:** push/PR → Node 22, corepack pnpm, `pnpm install --frozen-lockfile`, Postgres 16 service with `btree_gist` + `pg_trgm`, `pnpm turbo run lint typecheck test build`, dummy env values only.
- **Verify:** `actionlint` if available.

### T107 · HAIKU* · `packages/env` (validated config)
- **Depends on:** T101
- **Files:** `packages/env/**`
- **Steps:** Zod schema per app listing every variable in `docs/plan/env.md` with the documented defaults (`PLATFORM_FEE_ENABLED=false`, `SUBSCRIPTION_REQUIRED=false`, …). Export `getEnv(service)`. Fail fast naming the variable, **never printing the value**. Refuse `sk_live_` Stripe keys unless `STRIPE_LIVE_MODE_ALLOWED=true`. Coerce booleans safely (`"false"` must be false).
- **Verify:** tests: defaults, bad values, `"false"` string, live-key refusal, missing-variable message contains the name and not the value.

### T108 · HAIKU* · `packages/pricing`
- **Depends on:** T107
- **Files:** `packages/pricing/**`
- **Steps:** pure functions per the `docs/plan/env.md` fee formula: `quote({hourlyRateCents, minutes, fee:{enabled,bps,minCents,maxCents}})` → `{payCents, feeCents, totalChargeCents, feeEnabled}`, half-up rounding, integer math only, `minutes` ≥ 0, rate > 0. Also `estimatePay(rate, startAt, endAt)`.
- **Verify:** table-driven tests incl. rounding edges (e.g. 1,525 ¢/h × 7 min), fee disabled ⇒ fee 0 regardless of bps, min/max clamps, large values, property test `total = pay + fee`, `pay` never depends on the fee.

### T109 · HAIKU · Logging and request ids
- **Depends on:** T101
- **Files:** `packages/observability/**`
- **Steps:** `pino` logger with redaction (`phone`, `phoneNumber`, `authorization`, `token`, `secret`, `email`), request-id propagation (`x-request-id`), helper to log service-call latency. Never log bodies.
- **Verify:** test that logging an object containing `phone` prints `[Redacted]`.

**Gate M1:** `pnpm turbo run lint typecheck test` green; schemas/roles on `dev`; contracts, service-auth, events, env, pricing tests green.

## M2 — Core (`apps/web`)

Specs: `docs/plan/schemas.md` §1, `docs/plan/api.md` Core.

### T200 · OPUS · App Router skeleton
- **Depends on:** M1
- **Steps:** read the installed Next.js docs; `src/app` with root layout (`lang="es-PR"`), error/not-found, coarse-redirect middleware/proxy only, `lib/session.ts` (`getSession()`, `requireUser()` wrapped in React `cache()`). Keep legacy `pages/` until T290.
- **Verify:** build OK; `/` renders from the App Router.

### T201 · HAIKU · Public shell, i18n dictionary, remove chat
- **Depends on:** T200
- **Files:** `apps/web/src/app/(public)/**`, `components/{Header,Footer,Layout}/**`, `packages/ui/src/i18n/es-PR.ts`, `constants/**`, `components/Chat/**` (delete), `package.json`
- **Steps:** port home/about/nav/footer; introduce the dictionary and use it; `COMPANY_INFO` stays the single brand constant; delete the chat widget and `react-chat-widget`.
- **Verify:** build; `/` and `/about` render; no chat dependency in the lockfile.

### T202 · OPUS · Better Auth (Google + phone)
- **Depends on:** T200, T104 (G3 accounts; use the console SMS sender until then)
- **Steps:** read the installed Better Auth docs. Prisma adapter on schema `core`; Google provider; **phone-number plugin with phone-first sign-up** (verify in the docs that sign-up-on-verify is supported; **if not, STOP** and report); E.164 normalisation (regions `PR`/`US`); `SmsSender` interface (`TwilioVerifySender`, `ConsoleSender`); abuse controls: per-number and per-IP rate limits, attempt caps, `+1`-only destinations, bot protection on the send-code route (Vercel BotID), daily-volume alarm hook; never auto-link accounts by unverified email; cookie/stateless session mode if the installed version offers it. Mount at `app/api/auth/[...all]/route.ts`. Generate the Better Auth tables with its CLI into `core`.
- **Verify:** unit tests for limiter and normaliser; manual: sign in with the console sender.

### T203 · HAIKU · Auth UI
- **Depends on:** T202
- **Files:** `apps/web/src/app/(auth)/**`, `components/auth/**`
- **Steps:** login page: "Continuar con Google" and phone form (number → code), react-hook-form + Zod, Spanish errors from the dictionary, accessible labels, loading/disabled states, resend timer. Use the client helpers from T202; do not touch server config.
- **Verify:** typecheck; Testing Library tests for both forms.

### T204 · OPUS · Core Prisma schema + seed
- **Depends on:** T104, T102
- **Files:** `apps/web/prisma/schema.prisma`, `prisma/seed.ts`, `prisma/legacy-migrations/`
- **Steps:** archive the old migrations; implement `docs/plan/schemas.md` §1 exactly (including `tipPolicy`, `tipNote`, `isListed`); migration `core_baseline`; seed per the spec.
- **Verify:** `prisma validate`; `prisma migrate dev` on the task branch; `\dt core.*`.

### T205 · OPUS · Authorization library
- **Depends on:** T204
- **Files:** `apps/web/src/server/authz/**`
- **Steps:** `requireMembership`, `requireOwner`, `canRevealPhone(viewer, restaurant, worker)` (ACTIVE OWNER of that restaurant **and** an unrevoked, unexpired `ContactGrant`), `revealPhone` (checks, writes `ContactAccessLog` in the same transaction, returns the number). Reads the DB on each call; per-request `cache()` only.
- **Verify:** acceptance rows E1–E6, E8 as tests.

### T206 · HAIKU* · Owner flows: restaurant, tip policy, invites
- **Depends on:** T205
- **Files:** `apps/web/src/app/(dashboard)/restaurants/**`, `actions/restaurants.ts`, `components/Forms/**`
- **Steps:** Server Actions with Zod: `createRestaurant` (caller becomes OWNER via `Membership`), `updateRestaurant` incl. **`tipPolicy` (POOLED/INDIVIDUAL/NONE), `tipNote` ≤ 280, `isListed`**, `createInvite` (random token, store only its SHA-256, show the link once), `revokeInvite`. Owner always comes from the session, never from input. The form shows the tip-policy selector with the helper text "Las propinas se manejan directamente en el restaurante, fuera de la app." and a preview of how it appears to workers. Slug generated server-side.
- **Verify:** action tests with a mocked session (non-owner rejected; client-supplied `userId` ignored).

### T207 · OPUS · Hiring state machine, invites, grants
- **Depends on:** T205
- **Steps:** transitions per Appendix D, allowed actor per edge, invite acceptance by a signed-in user, token-hash lookup, expiry, scheduled route `/api/internal/invites/purge` that deletes expired invites and nulls `contactEncrypted`. `→ACTIVE` creates `ContactGrant(HIRE)`; `→ENDED` sets `revokedAt`. **Seat limits apply only when `SUBSCRIPTION_REQUIRED=true`.** A phone must be verified before `→ACTIVE`. Emit `core.membership.activated|ended`, `core.contact_grant.created|revoked` through the outbox.
- **Verify:** transition-table tests (every legal and illegal edge); seat-limit test with the flag on and off.

### T208 · HAIKU* · Hiring UI
- **Depends on:** T206, T207
- **Files:** `apps/web/src/app/(dashboard)/team/**`, `(dashboard)/join/**`, `components/team/**`
- **Steps:** owner: members by status with Contratar / Rechazar / Terminar; worker: "unirme con clave" page and the notice "Tu número de teléfono será visible para el dueño del restaurante si te contratan."; **phone-reveal button for owners only**; "teléfono verificado ✓" badge.
- **Verify:** component tests with mocked sessions: a non-owner never renders the reveal button.

### T209 · OPUS · Restaurant billing (built, switchable)
- **Depends on:** T204, T107
- **Steps:** `Subscription` per restaurant; Checkout Session action (price ids from config); webhook `app/api/webhooks/stripe/route.ts` (`await req.text()`, signature verified); handle `checkout.session.completed`, `customer.subscription.updated|deleted`, `invoice.paid|payment_failed`; dedupe by `StripeEvent`; update `Subscription` only (**never roles**); `hasEntitlement(restaurantId, feature)` returns **true for everything when `SUBSCRIPTION_REQUIRED=false`**.
- **Verify:** signed-fixture tests: duplicate ignored, out-of-order `updated` does not regress, cancel does not change memberships; entitlement helper with the flag on/off.

### T210 · HAIKU · Pricing and billing UI (hidden while off)
- **Depends on:** T209
- **Files:** `apps/web/src/app/(dashboard)/billing/**`, `components/Header/HeaderWithThreeColumns.tsx` (rewrite), `config/plans.ts`
- **Steps:** tiers as data; real feature text; status panel. **When `SUBSCRIPTION_REQUIRED=false` the page shows "Gratis durante el lanzamiento" and no checkout button, and the nav omits Billing.**
- **Verify:** tests for both flag values.

### T211 · OPUS · Core events and outbox drain route
- **Depends on:** T105, T207
- **Steps:** wire `enqueue` into every state change; `/api/internal/outbox/drain` (scheduled) and `/api/internal/events` (QStash-signed); emit `core.restaurant.updated` (public fields only: name, slug, townCode, description, logoUrl, tipPolicy, tipNote, isListed) and `core.user.phone_verified` (`{userId, phoneE164}` → consumed **only** by Notifications).
- **Verify:** integration test: activate a membership → outbox row → drain → in-memory bus receives it once.

### T212 · HAIKU* · Terms of Service and Privacy Policy pages
- **Depends on:** T201
- **Files:** `apps/web/src/app/(public)/{terminos,privacidad}/page.tsx`, `src/constants/{TermsOfService,PrivacyPolicy}.ts`
- **Steps:** render the existing legal constants as pages (the **text is a placeholder until G4**); add a consent checkbox + links at sign-up; record `termsAcceptedAt` and `termsVersion` on the user (Better Auth `additionalFields`). Version string comes from one constant.
- **Verify:** tests: sign-up cannot complete without consent. **Do not edit the legal wording**; the human/counsel provides it (G4).

### T213 · HAIKU · Public restaurant page
- **Depends on:** T206
- **Files:** `apps/web/src/app/(public)/r/[slug]/page.tsx`
- **Steps:** public page for listed restaurants: name, town, description, logo, **tip policy + note**, rating (later). No address line, no staff, no phone. `isListed=false` → 404.
- **Verify:** tests: unlisted 404; the address never appears in the HTML.

### T290 · HAIKU · Retire legacy pages in `apps/web`
- **Depends on:** T208, T210
- **Steps:** delete migrated `pages/**`, `requireAuth.ts`; nothing may import tRPC for Core flows.
- **Verify:** `pnpm turbo run build`.

**Gate M2:** user signs in by Google or phone → creates a restaurant with a tip policy → invites and hires a second user → only the owner reveals the phone (logged) → Stripe test checkout works with the flag on and is hidden with it off. E1–E8, E13, E14, E28 green. G3, G4 satisfied.

## M3 — Workforce (`apps/workforce`) — spec `docs/plan/schemas.md` §2

### T300 · OPUS · Scaffold, schema, overlap constraint
- **Depends on:** M1
- **Steps:** Next.js API-only app; implement §2 models; manual SQL migration `001_shift_constraints_manual` exactly as written (incl. `shift_gig_has_rate`).
- **Verify:** two overlapping inserts → `23P01`; adjacent allowed; cancelled doesn't block; GIG without rate rejected.

### T301 · OPUS · Shift domain service
- **Depends on:** T300, T103, T105
- **Steps:** create/update/cancel/publish/assign/unassign, each one transaction with `version` checks, `Idempotency-Key`, outbox events, `23P01 → 409 SHIFT_OVERLAP`. Assign = Calendar `reserve` → local update → Calendar `commit`; compensate with `release` on failure. Until Calendar exists, use a typed stub.
- **Verify:** concurrency (two parallel assigns, one wins); idempotent retry returns the same response.

### T302 · HAIKU* · REST routes
- **Depends on:** T301
- **Files:** `apps/workforce/src/app/api/v1/**`, `src/lib/http.ts`
- **Steps:** thin handlers per `docs/plan/api.md` Workforce: `withServiceAuth` → Zod parse → domain call → `parseOut`. RFC 7807-style errors. **Tenant check on every route** (`token.tenant === restaurantId`).
- **Verify:** route tests: 401, 403 wrong tenant, 400 validation, 200.

### T303 · HAIKU · Scheduled-hours endpoint
- **Depends on:** T301
- **Files:** `apps/workforce/src/domain/hours.ts`, route `GET /api/v1/hours`
- **Steps:** minutes per staff per ISO week in the restaurant zone from ASSIGNED/PUBLISHED/COMPLETED shifts; split shifts that cross midnight/week boundaries.
- **Verify:** unit tests incl. a Sunday-night shift.

### T304 · HAIKU · Positions, StaffRef consumer, time off, swaps
- **Depends on:** T300, T105
- **Files:** `apps/workforce/src/{domain,app/api}/{positions,time-off,swaps,events}/**`
- **Steps:** position CRUD; `core.membership.*` consumer → `StaffRef` upsert via `consumeOnce`; time-off and swap lifecycle (an approved swap reassigns through the T301 assign function).
- **Verify:** tests incl. duplicate and out-of-order events.

### T305 · HAIKU · Workforce acceptance tests
- **Depends on:** T302
- **Files:** `apps/workforce/tests/**`
- **Steps:** implement E9, E12 (workforce side), E21 (workforce side) against real Postgres.

**Gate M3:** overlap is impossible at the DB level; hours match hand-computed fixtures.

## M4 — Calendar (`apps/calendar`) — spec `docs/plan/schemas.md` §3

### T400 · OPUS · Scaffold and schema
- **Depends on:** M1
- **Steps:** models §3; manual SQL `001_occupancy_constraints_manual`. `IMPORTED_BUSY` is outside the constraint by design.
- **Verify:** overlap tests as T300.

### T401 · OPUS · Reservation API
- **Depends on:** T400, T103
- **Steps:** `reserve` (idempotent, TTL ≤ 600 s, **409 `OCCUPIED` with no detail**), `commit`, `release`, `check-many`; reservations past expiry ignored and purged by `/occupancy/expire`; the reserve function also rejects overlap with `IMPORTED_BUSY`. Emit `calendar.occupancy.reserved|released`.
- **Verify:** concurrency (two restaurants, one 409); expiry frees time; idempotent retry; imported busy blocks reservation.

### T402 · HAIKU* · ICS upload and parse
- **Depends on:** T400
- **Files:** `apps/calendar/src/domain/ics/**`, route `POST /api/v1/imports`, `tests/fixtures/**`
- **Steps:** accept `text/calendar` ≤ `ICS_MAX_BYTES`; parse with a maintained library (record the choice; must handle `RRULE`, `EXDATE`, `VTIMEZONE`, all-day, `TRANSP:TRANSPARENT` = skip, cancelled events = skip); expand recurrences only inside `[now−7d, now+90d]`, cap `ICS_MAX_OCCURRENCES`; store **only start/end** (discard SUMMARY, DESCRIPTION, LOCATION, ATTENDEE, ORGANIZER, URL); replace the user's previous import atomically in one transaction; **never fetch any URL found in the file**.
- **Verify:** fixtures: Google export, Apple export, weekly recurring, all-day, cancelled, tz-shifted, oversized (413), recurrence bomb (422); a test asserts no title text survives in the DB.

### T403 · HAIKU · Availability rules, sharing, weekly hours
- **Depends on:** T400
- **Files:** `apps/calendar/src/{domain,app/api}/availability/**`, `hours/**`
- **Steps:** per `docs/plan/api.md` Calendar. `GET /availability` returns windows **only if shared with that restaurant** (403 otherwise); `freeOnly` subtracts occupancy and imported busy; `GET /hours/me` sums SHIFT blocks across restaurants. Emit `calendar.availability.updated` (windows for the next 60 days).
- **Verify:** unshared → 403; `freeOnly` subtraction; WEEKLY rule expansion across a week boundary.

### T404 · HAIKU* · Worker ICS feed
- **Depends on:** T400
- **Files:** `apps/calendar/src/app/api/feed/[token]/route.ts`
- **Steps:** `text/calendar` feed of the worker's SHIFT blocks, title "Turno — {restaurant}" (**no pay, no address, no other staff**), unguessable token (store hash, peppered with `FEED_TOKEN_PEPPER`), regenerate/revoke.
- **Verify:** output parses; revoked → 404.

### T405 · HAIKU · Occupancy from Workforce events
- **Depends on:** T401, T105
- **Files:** `apps/calendar/src/events/**`
- **Steps:** consume `workforce.shift.assigned|changed|cancelled` with `consumeOnce`; keep SHIFT blocks in sync; if a block cannot be created (conflict), emit `calendar.occupancy.conflict`.
- **Verify:** duplicate and out-of-order tests (E12).

### T406 · HAIKU · Calendar acceptance tests
- **Depends on:** T405
- **Files:** `apps/calendar/tests/**`
- **Steps:** implement E10, E11 against real Postgres.

**Gate M4:** two restaurants cannot both book one worker; an uploaded `.ics` blocks that time; the worker's feed lists confirmed shifts.

## M5 — Frontend integration and the new scheduler (`apps/web`) — spec `docs/plan/scheduler.md`

### T500 · OPUS · Service clients
- **Depends on:** M2, M3, M4
- **Files:** `apps/web/src/server/clients/{workforce,calendar,marketplace,payments}.ts`
- **Steps:** typed `fetch` clients that mint a service token per call (`sub` = acting user, `tenant` = restaurant), validate responses with `packages/contracts`, map error codes to typed exceptions, 5 s timeout, retry only idempotent GETs, forward `x-request-id`.
- **Verify:** tests with a fake server.

### T520 · OPUS · Scheduler spike and decision
- **Depends on:** M1
- **Files:** `packages/scheduler-ui/**` (prototype), `docs/plan/scheduler-decision.md`
- **Steps:** timeboxed prototype of the props contract in `docs/plan/scheduler.md` with fixtures (60 staff × 7 days). Test against acceptance items 1–5. If met → proceed with the in-house build; else evaluate `react-big-schedule` (MIT) behind the same contract (check last release, open issues, React version support). Write the decision and reasons.
- **Acceptance:** decision recorded; the props contract is frozen.

### T521 · HAIKU · Time math module
- **Depends on:** T520
- **Files:** `packages/scheduler-ui/src/time.ts`, `time.test.ts`
- **Steps:** pure functions: view range for day/week in a zone, minutes-from-view-start ↔ ISO, snapping, overnight clipping, split a shift at the view edges. Use `date-fns` + `@date-fns/tz`.
- **Verify:** tests incl. an 18:00–02:00 shift, week boundary, snap 15/30.

### T522 · HAIKU · Grid layout and rendering
- **Depends on:** T521
- **Files:** `packages/scheduler-ui/src/{Scheduler,Row,ShiftBlock,Header}.tsx`, `styles.css`
- **Steps:** resources grouped by `group`, an "open shifts" row on top, header with days/hours and slots for host-supplied totals, tones (contrast-safe colours plus a pattern/label so colour is never the only signal), sub-lanes for a person's overlapping blocks, print CSS.
- **Verify:** render tests; axe-core check passes.

### T523 · HAIKU · Drag, resize, create
- **Depends on:** T522
- **Files:** `packages/scheduler-ui/src/interactions/**`
- **Steps:** `@dnd-kit/core` pointer + touch sensors (long-press on touch); move across rows/time, resize both edges, drag on an empty cell to create; snapping; optimistic update with rollback when the handler rejects; disabled on `readOnly`; handlers only on drop.
- **Verify:** user-event tests for each gesture; rollback test.

### T524 · HAIKU · Keyboard and accessibility
- **Depends on:** T523
- **Files:** `packages/scheduler-ui/src/a11y/**`
- **Steps:** roles `grid/row/gridcell`; arrows move by one snap, `Shift+arrows` resize, `Enter` open, `Delete` remove; visible focus; live region announcing results ("Turno movido a …"); accessible name per shift.
- **Verify:** key-handling tests; axe clean.

### T525 · HAIKU · Mobile agenda view
- **Depends on:** T522
- **Files:** `packages/scheduler-ui/src/Agenda.tsx`
- **Steps:** below 768 px render an agenda grouped by day with tap-to-edit; no drag.
- **Verify:** viewport tests.

### T526 · HAIKU · Adapter and dev playground
- **Depends on:** T500, T523
- **Files:** `apps/web/src/components/schedule/adapter.ts` (+ test), `apps/web/src/app/dev/scheduler/page.tsx` (dev only; 404 in production)
- **Steps:** `ShiftDto/StaffDto/PositionDto → SchedulerShift/SchedulerResource` and back; `source=GIG` → tone `gig`, `staffId=null` → `open`, `DRAFT` → `draft`.
- **Verify:** adapter round-trip tests.

### T527 · OPUS · Scheduler Playwright suite
- **Depends on:** T526
- **Files:** `apps/web/tests/e2e/scheduler.spec.ts`
- **Steps:** drag, resize, create, keyboard, rollback on a forced 409; Chromium and a mobile viewport.
- **Verify:** `pnpm --filter @mesero/web exec playwright test scheduler`.

### T501 · HAIKU* · Owner schedule page
- **Depends on:** T526
- **Files:** `apps/web/src/app/(dashboard)/schedule/**`
- **Steps:** a Server Component loads shifts/staff via the clients; a client component wraps `<Scheduler>`; handlers are Server Actions; 409 `SHIFT_OVERLAP`/`OCCUPIED`/`CONFLICT` → friendly Spanish messages from the dictionary; "Publicar semana"; "Copiar semana anterior" (creates DRAFT copies).
- **Verify:** component tests with mocked clients.

### T502 · HAIKU · Worker views
- **Depends on:** T500
- **Files:** `apps/web/src/app/(dashboard)/me/**`
- **Steps:** "Mis turnos", "Mi disponibilidad" (weekly editor + sharing toggles per restaurant), "Subir calendario (.ics)" with the text "Solo guardamos cuándo estás ocupado, nunca los detalles.", "Mis horas" (weekly total across restaurants), link to the personal ICS feed.
- **Verify:** component tests; upload posts to the Server Action.

### T503 · HAIKU · Owner hours and gaps view
- **Depends on:** T500
- **Files:** `apps/web/src/app/(dashboard)/schedule/{gaps,hours}/**`
- **Steps:** open shifts by day with required positions; hours per staff per week.
- **Verify:** tests/typecheck.

**Gate M5:** an owner runs a real schedule end to end with the new scheduler; the scheduler acceptance list (1–12) passes; a worker uploads a calendar and sees their hours. No Mobiscroll anywhere.

## M6 — Marketplace (`apps/marketplace`) — spec `docs/plan/schemas.md` §4, `docs/plan/api.md` Marketplace

### T600 · OPUS · Scaffold and schema
- **Depends on:** M2, M4
- **Steps:** implement §4 models and the manual SQL (checks, GIN/trigram indexes, `match_one_confirmed_per_shift`).
- **Verify:** migration applies on a task branch; constraint tests.

### T601 · OPUS · Read-model consumers
- **Depends on:** T600, T105
- **Steps:** consume `core.restaurant.updated` → `RestaurantPublic`; `calendar.availability.updated` → `WorkerAvailability`. Idempotent and version-aware.
- **Verify:** duplicate/out-of-order tests.

### T602 · HAIKU* · Worker profiles and preferences
- **Depends on:** T600
- **Files:** `apps/marketplace/src/{domain,app/api/v1/profile}/**`, `apps/web/src/app/(dashboard)/me/profile/**`
- **Steps:** CRUD for the caller's profile: positions, towns (from `municipios`), preferred days/time bands, max hours/week, **min hourly rate**, shift length bounds, `discoverable` toggle (default **off**), block list. Public DTO = first name + last initial only; `phoneVerified` is a flag.
- **Verify:** DTO test proves no phone/email/surname in search results (E6).

### T603 · OPUS · Search design
- **Depends on:** T600
- **Files:** `docs/marketplace-search.md`
- **Steps:** filters (position, towns, availability overlap — only workers who **shared** with the asking restaurant, min rating, free text), ranking, keyset pagination, privacy-safe DTO, blocks honoured both ways, rate limits.

### T604 · HAIKU* · Worker search API and UI
- **Depends on:** T603
- **Files:** `apps/marketplace/src/app/api/v1/search/**`, `apps/web/src/app/(dashboard)/find-staff/**`
- **Steps:** exactly `docs/marketplace-search.md`; the caller must be an owner/manager of the asking restaurant (token `tenant`); result cards with reasons.
- **Verify:** blocked excluded; non-discoverable excluded; availability only when shared (E18, E19).

### T605 · OPUS · Matching engine (`packages/matching`)
- **Depends on:** T102
- **Steps:** pure functions: `hardFilter` (position, availability covers the shift, no occupancy overlap, hours cap, rest gap, not blocked, town in preferences, **`posting.hourlyRateCents ≥ worker.minHourlyCents`**, shift length within bounds), `restaurantScore` (urgency, position fit, rating, reliability), `workerScore` (preference fit, **hourly rate vs minimum**, **tip-policy preference**, distance by town), `rank(candidates, mode)` with `FILL_GAPS` weights 0.7/0.3 and `PREFERENCES` 0.3/0.7 from a config object. Every result carries `reasons: string[]` (dictionary keys). Hard-filter order documented.
- **Verify:** property tests: hard filters never violated; determinism; reasons present (E20).

### T606 · HAIKU · Recommendation endpoints and nightly job
- **Depends on:** T605, T600
- **Files:** `apps/marketplace/src/{domain/recommend,app/api/v1/recommendations}/**`, `apps/web/src/app/(dashboard)/{fill-gaps,for-you}/**`
- **Steps:** per `docs/plan/api.md`; occupancy checked via Calendar `check-many` before ranking; the nightly scheduled route fills `Recommendation`. UI lists with reason chips.
- **Verify:** fixture tests.

### T607 · OPUS · Postings, public gig board and tip policy
- **Depends on:** T601, T301
- **Steps:** `POST /postings` (owner): creates the **open GIG shift in Workforce** (idempotency key) then the `Posting` with `hourlyRateCents` (required, > 0, ≥ `MIN_HOURLY_RATE_CENTS`) and tip policy (**defaults to the restaurant's, override allowed**); `GET /gigs` and `/gigs/{id}` **public**, rate-limited by IP, showing hourly rate, estimated pay for the shift (`estimatePay`), tip policy + note, town, restaurant name/rating; **never** street address, staff, or contact. Posting cancel/expire jobs.
- **Verify:** rate floor; override; address never serialised; unlisted restaurants excluded (E29–E31).

### T608 · HAIKU* · Public gig board UI
- **Depends on:** T607
- **Files:** `apps/web/src/app/(public)/gigs/**`
- **Steps:** public, indexable page: filters (town, position, date, min rate, tip policy), cards with a clear tip badge ("Propinas: pozo común" / "Propinas: individuales" / "Sin propinas") and the sentence "Las propinas se manejan fuera de la app."; "Aplicar" requires sign-in (redirect back). Spanish; server-rendered; no personal data.
- **Verify:** render tests; the page has no address or phone strings.

### T609 · OPUS · Mutual-match state machine
- **Depends on:** T600, T301, T401, T207, T607
- **Steps:** Appendix D. On both-yes: `RESERVING` → Workforce `assign` (idempotency key = match id) → `CONFIRMED` → Core `POST /api/internal/contact-grants` (`BOOKING`, expires `CONTACT_GRANT_AFTER_SHIFT_DAYS` after the shift); on 409 → `FAILED` + notify both. Rate frozen on the offer at creation. A worker cannot accept a **paid** posting unless Payments reports payouts enabled (stub until T802). Expiry job (`OFFER_TTL_HOURS`). The posting becomes `FILLED`; other pending offers expire. Document cancellation consequences in `docs/marketplace-matching.md`.
- **Verify:** E15, E16, E17; both acceptance orders; double-accept; the worker booked elsewhere → `FAILED`; grant only on `CONFIRMED`.

### T610 · HAIKU · Offer and application UIs
- **Depends on:** T609
- **Files:** `apps/web/src/app/(dashboard)/{offers,applications}/**`
- **Steps:** owner sends an offer or reviews applications; worker browses postings, applies, accepts/declines; every card shows hourly rate and tip policy; **no contact data on either side**.
- **Verify:** component tests.

### T611 · HAIKU · Ratings, block, report
- **Depends on:** T609
- **Files:** `apps/marketplace/src/{domain,app/api/v1}/{ratings,blocks,reports}/**`, UI under `apps/web/.../ratings`
- **Steps:** after `COMPLETED`, each side rates once (1–5 + optional comment, no edit after 24 h); aggregate to `WorkerProfile` and `RestaurantPublic`; block/report actions.
- **Verify:** one rating per side; none before completion.

**Gate M6:** end to end on `dev`: owner posts a gap with an hourly rate and tip policy → worker sees it on the public board, applies → owner accepts → shift assigned → owner reveals the phone → the worker cannot be double-booked elsewhere. **G5 decided before real users.**

## M7 — Notifications (`apps/notifications`) — spec `docs/plan/schemas.md` §6

### T700 · OPUS · Scaffold, consumer, preferences
- **Depends on:** M1
- **Steps:** §6 models; consumer for the events marked "notify" in Appendix B; Spanish templates by event type; `Channel` interface; dedupe by `(eventId,userId,channel)`; quiet hours except urgent types; `core.user.phone_verified` → `SmsContact` (the one sanctioned phone copy; unreachable from any read endpoint).
- **Verify:** tests with the in-memory bus; a test that no route returns `phoneE164`.

### T701 · HAIKU · Web Push
- **Depends on:** T700
- **Files:** `apps/notifications/src/channels/push/**`, `apps/web/public/sw.js`, `apps/web/src/components/PushOptIn.tsx`
- **Steps:** VAPID push (record the library), subscribe/unsubscribe endpoints, opt-in with an explanation (iPhone needs the PWA installed). Remove generated Workbox files in `public/`.
- **Verify:** tests with a fake sender.

### T702 · HAIKU* · SMS and email channels
- **Depends on:** T700
- **Files:** `apps/notifications/src/channels/{sms,email}/**`
- **Steps:** SMS via the `SmsSender` abstraction (separate spend counters, `FEATURE_SMS_NOTIFICATIONS` kill switch, `SMS_DAILY_CAP_PER_USER`), STOP/START handling at `/api/internal/sms/inbound`; email through a provider interface with a console implementation.
- **Verify:** cap, opt-out, kill switch.

**Gate M7:** offer received, match confirmed, shift changed and shift reminder reach a worker by push or SMS exactly once (E21).

## M8 — Payments (`apps/payments`) — **Stripe test mode only until G6** — spec `docs/plan/schemas.md` §5

### T800 · HUMAN · Legal and Stripe readiness (G5, G6)
- **Steps:** counsel review (classification, tipped-wage rules, payout terms); enable Stripe Connect; confirm merchant of record; **decide the failed-charge policy** (proposed default: the worker is still paid by the platform and the restaurant is suspended from posting until settled); decide who bears Stripe processing fees while the platform fee is off (proposed default: the platform).

### T801 · OPUS · Payments design doc and scaffold
- **Depends on:** M6
- **Files:** `docs/payments.md`, `apps/payments/**`
- **Steps:** write the design: Express accounts for workers; the restaurant saves a payment method (SetupIntent); **pay = hourly rate × confirmed minutes ÷ 60** (`packages/pricing`); charge `payCents + feeCents` (fee 0 while off) when the restaurant confirms the shift (or auto-confirms `PAY_AUTO_CONFIRM_HOURS` after the end with no dispute); transfer `payCents` to the worker; double-entry ledger (`RESTAURANT_RECEIVABLE`, `WORKER_PAYABLE`, `PLATFORM_FEE`, `STRIPE_FEES`, `PLATFORM_CASH`); idempotency keys on every Stripe call; tips explicitly out of scope. Scaffold the app and schema §5.
- **Verify:** `prisma validate`; the doc lists every state transition.

### T802 · HAIKU* · Worker onboarding (Connect Express)
- **Depends on:** T801
- **Files:** `apps/payments/src/{domain/accounts,app/api/v1/accounts}/**`, `apps/web/src/app/(dashboard)/me/payouts/**`
- **Steps:** create/fetch an Express account, return the onboarding link, handle `account.updated` (Connect webhook, own signing secret, deduped), show status. Expose `payoutsEnabled` to Marketplace for the T609 check.
- **Verify:** signed-fixture tests.

### T803 · OPUS · Charge, ledger and payout
- **Depends on:** T801, T609, T108
- **Steps:** on `marketplace.match.completed` create the `Payment` with the **frozen hourly rate** and scheduled minutes; `POST /payments/{matchId}/confirm` (restaurant; `confirmedMinutes` within `PAY_HOURS_ADJUST_MAX_MINUTES` of scheduled, with a reason); `/payments/auto-confirm` schedule; off-session charge; ledger entries (balanced per payment); transfer to the worker; handle `payment_intent.succeeded|payment_failed`, `transfer.created`, `charge.refunded`; every handler idempotent and ordered; reconciliation route comparing ledger to Stripe; emit `payments.*`.
- **Verify:** E24, E26, E27 + success, failure, duplicate webhook, refund, rounding.

### T804 · HAIKU · Payments UI
- **Depends on:** T803
- **Files:** `apps/web/src/app/(dashboard)/{payments,earnings}/**`
- **Steps:** restaurant: payment-method setup (Stripe Elements, test keys), confirm worked hours (prefilled), see charges (fee line **only if** `PLATFORM_FEE_ENABLED`); worker: earnings per shift with status, rate and hours. No card data touches our servers.
- **Verify:** component tests for the flag on/off.

### T805 · OPUS · Disputes, refunds, reconciliation
- **Depends on:** T803
- **Steps:** dispute window (`PAY_DISPUTE_WINDOW_HOURS`), either side may dispute; refunds by admin action only; alert event on any ledger/Stripe mismatch.
- **Verify:** tests.

**Gate M8:** a full test-mode cycle (hourly rate → hours → charge → payout); ledger balances to zero per payment; no live key present; no fee line while the flag is off.

## M9 — Hardening and cutover

### T900 · HAIKU · Acceptance suite from the matrix
- **Depends on:** M6
- **Files:** `tests/acceptance/**`
- **Steps:** implement every row of Appendix E as `E<n>_<slug>` (Playwright for UI, Vitest + Postgres for domain). Rows that depend on later milestones use `test.skip` with the task id until that milestone lands.
- **Verify:** green on a fresh `dev` branch.

### T901 · OPUS · Security review
- **Depends on:** T900
- **Steps:** read the diffs, not summaries: authz on every route (scopes + tenant), every phone exposure path (`grep` every select/DTO/log), upload and SSRF limits, SMS abuse controls, webhook verification (Stripe, Connect, QStash, SMS inbound), public-endpoint rate limits, CSP/headers, secrets scan (`git grep` key patterns, `.npmrc`), dependency audit. Write `docs/security-review.md`.
- **Acceptance:** E25 passes; findings fixed or accepted by the human.

### T902 · HAIKU · Remove legacy code
- **Depends on:** T901
- **Steps:** delete remaining legacy pages, `server/{trpc,context,wssDevServer,prodServer,requireAuth}.ts`, `utils/trpc.ts`, `controllers/**`, `render.yaml`, `tsconfig.server.json`, `sandbox.config.json`, tRPC/ws/superjson/react-query/NextAuth packages, `public/workbox-*`, any Mobiscroll remnants.
- **Verify:** `pnpm turbo run lint typecheck test build` green; `grep -R "trpc\|next-auth\|mobiscroll" apps packages` empty.

### T903 · OPUS · Vercel configuration
- **Depends on:** T902
- **Steps:** one Vercel project per app (root directory set); config per app (`vercel.ts`/`vercel.json`) with **Schedules** for outbox drain, invite purge, reservation expiry, nightly recommendations, auto-confirm, reconcile, offer expiry; region `iad1`; preview deployments use Neon branches; migrations run in a **CI release step** (`prisma migrate deploy`), never on build; `docs/env.md` mapping variables to projects; BotID on the sign-in routes; Vercel firewall rate limits for `/gigs` and send-code.

### T904 · HAIKU · Documentation
- **Depends on:** T902
- **Files:** root `README.md` (replace the tRPC template), `apps/*/README.md`, `docs/architecture.md`, `CLAUDE.md`
- **Steps:** a newcomer can run the web app locally from the README; `CLAUDE.md` updated to the new layout/commands; copy diagrams from `ANALYSIS.md`.

### T905 · HUMAN · Go-live checklist (G7)
- **Steps:** brand and domain; production Neon plan and backups; production secrets in Vercel; Twilio sender registration complete; Stripe live keys only if G6 passed; Terms/Privacy published (G4); support email; status page; set `MIN_HOURLY_RATE_CENTS`; decide when to flip `PLATFORM_FEE_ENABLED` and `SUBSCRIPTION_REQUIRED`.

**Done when:** Appendix E is green, the security review is closed, legacy code is gone, the checklist is signed.

## M10 — Positions screen (found in the 2026-12-04 local demo)

A new restaurant cannot schedule anyone: the scheduler needs at least one position, and no screen creates one
(`createPosition` exists in `apps/web/src/server/clients/workforce.ts` but nothing calls it). The owner sees
"Esta cuenta no tiene puestos. Crea uno antes de programar turnos." with no way forward. Positions are rows in
`workforce.position` (`code` from `PositionCode`, free-text `label`, unique per restaurant on code + label);
shifts reference them by `positionId`, so a position is never deleted, only archived.

### T1000 · OPUS · Positions API: rename and archive
- **Depends on:** —
- **Files:** `packages/contracts/src/api/workforce.ts`, `apps/workforce/prisma/{schema.prisma,migrations/**}`, `apps/workforce/src/server/positions/**`, `apps/workforce/src/app/api/v1/positions/**`, `apps/web/src/server/clients/workforce.ts`
- **Steps:**
  1. Migration: nullable `archived_at timestamptz` on `workforce.position`. Additive, so the live code keeps working (release workflow runs it before deploy).
  2. Contracts: `PositionDto` gains `archived: boolean`; `UpdatePositionBody = { name?: string (1..60, trimmed), archived?: boolean }` with at least one field; `ListPositionsQuery` gains `includeArchived?: 'true' | 'false'` (default false).
  3. `PATCH /api/v1/positions/:id` (`shifts:write`): load by id, 404 unless `restaurantId === actor.tenantId`; rename keeps the unique rule (409 `CONFLICT` on a duplicate code + name); archive/restore sets or clears `archived_at`.
  4. `GET /positions` hides archived rows unless `includeArchived=true`. Creating or moving a shift onto an archived position returns 422 `POSITION_ARCHIVED`; existing shifts on it still list and publish.
  5. Web client: `updatePosition(ctx, id, body)`; `listPositions` passes `includeArchived`.
- **Verify:** route tests for tenant isolation (other restaurant's id → 404), rename conflict, archive hides from the list, archived position rejected for a new shift but its existing shifts still returned; `prisma migrate diff` empty; contracts tests green.

### T1001 · HAIKU · Positions screen
- **Depends on:** T1000
- **Files:** `apps/web/src/app/(dashboard)/restaurants/[id]/positions/**`, `apps/web/src/components/positions/**`, `apps/web/src/app/(dashboard)/restaurants/page.tsx`, `packages/ui/src/i18n/es-PR.ts`
- **Steps:**
  1. Page `/restaurants/[id]/positions` (Server Component): `requireUser` + `requireMembership(OWNER | MANAGER)`; lists active positions (code label from `PositionCode` Spanish names + the custom name), and a collapsed "Archivados" section.
  2. Add form: `PositionCode` select (Mesero/a, Ayudante de mesero, Anfitrión/a, Bartender, Cocinero/a, Lavaplatos, Gerente, Otro) and a name field that defaults to the code's Spanish name. Server Action re-checks the membership, validates with the contract schema, maps `CONFLICT` to "Ya existe un puesto con ese nombre."
  3. "Agregar puestos comunes": one click creates Mesero/a, Bartender, Cocinero/a and Anfitrión/a, skipping any that exist (idempotent).
  4. Per row: rename inline, archive, and restore (from the archived section). Archiving warns that existing shifts keep the position.
  5. "Puestos" link on each row of "Mis restaurantes" next to Configuración / Invitaciones / Pagos.
  6. All copy in `es-PR.ts`; same form styling as the posting form (Turnos publicados y ofertas).
- **Verify:** component and action tests (STAFF gets 403/redirect, duplicate shows the message, common-positions button is idempotent); `pnpm turbo run lint test typecheck --filter=@mesero/web`; manual check in the local demo (`scripts/demo`).

### T1002 · HAIKU · Onboarding and empty states
- **Depends on:** T1001
- **Files:** `apps/web/src/actions/restaurants.ts`, `apps/web/src/app/(dashboard)/schedule/[restaurantId]/**`, `apps/web/src/components/schedule/board/ScheduleBoard.tsx`, `apps/web/src/app/(dashboard)/offers/[restaurantId]/**`, `packages/ui/src/i18n/es-PR.ts`, `tests/acceptance/src/matrix.ts`
- **Steps:**
  1. After "Crear restaurante" succeeds, go to `/restaurants/[id]/positions?nuevo=1`, which shows a short welcome line and the "Agregar puestos comunes" button first.
  2. Schedule page: when the restaurant has no active positions, show a banner above the board, "Antes de programar, crea los puestos de tu restaurante." with a link to the positions screen; the existing `noPositions` alert gets the same link.
  3. Matrix row **E33 · New restaurant · owner adds positions on the positions screen, then creates a shift on the board** (Vitest over the actions + board callback; no Playwright needed) and its test.
- **Verify:** E33 green; the acceptance guard passes; demo walk-through: create a restaurant → add common positions → drag a shift.

**Done when:** a brand-new owner can go from "Crear restaurante" to a published shift without leaving the UI.

## M11 — Who's who: names, ratings, photos and logos (found in the 2026-12-04 Stripe dry run)

An owner accepts applicants blind: `OfferDto` and `MatchDto` carry only `workerUserId`, so "Turnos publicados y
ofertas" and "Turnos y calificaciones" say "Trabajador". Photos and logos exist as fields
(`WorkerProfile.photoUrl`, `Restaurant.logoUrl`, Better Auth `User.image` from Google) but nothing sets the first
two and no screen shows a worker photo. Decisions (owner, 2026-12-04): owners see the applicant's first name + last
initial, rating, positions and photo; the Google photo is **opt-in** ("Usar mi foto de Google"); restaurant logos
show on gig cards; uploads are a separate card. Phones stay private (`revealPhone` only). Applying to (or being
offered) a restaurant's gig shares the worker card with that restaurant even when the profile is not discoverable.

### T1100 · OPUS · Worker card on offers and matches; image URL rules
- **Depends on:** —
- **Files:** `packages/contracts/src/api/marketplace.ts`, `packages/contracts/src/api/core.ts`, `packages/env/src/index.ts`, `apps/marketplace/src/domain/{offers,profile}/**`, `apps/marketplace/src/app/api/v1/{offers,matches}/**`, `apps/web/src/server/clients/marketplace.ts`, `docs/env.md`
- **Steps:**
  1. Contracts: `WorkerSummaryDto = WorkerCardDto.pick({ userId?, firstName, lastInitial, photoUrl, positions, ratingAvg, ratingCount })`; `OfferDto` and `MatchDto` gain `worker: WorkerSummaryDto.nullable().default(null)` (default keeps old producers and consumers compatible during deploy).
  2. Marketplace fills `worker` only for `role=restaurant` lists and single reads by the restaurant (one batched profile query per page, no N+1); `null` when the worker has no profile and for `role=worker`.
  3. Image URL rule, one helper in contracts (`ImageUrl`): `https:` on an allowed host list from env `IMAGE_URL_HOSTS` (default `lh3.googleusercontent.com` plus the Blob store host once T1104 lands); `http://localhost` only when `NODE_ENV=development`. Apply to `PutProfileBody.photoUrl` and the restaurant `logoUrl` input; stored values that fail the rule are returned as `null` (no arbitrary third-party images or tracking pixels in owners' browsers).
  4. Web client types follow the contracts.
- **Verify:** route tests: restaurant sees `worker` for its own offers/matches only (other tenant → 404), worker role gets `null`, no phone or user email anywhere in the DTO (assert keys), non-discoverable applicant still shown to that restaurant; `ImageUrl` unit tests (javascript:, data:, http on prod, unknown host rejected); contracts + marketplace green.

### T1101 · HAIKU · Owner sees who applied
- **Depends on:** T1100
- **Files:** `apps/web/src/components/common/Avatar.tsx` (new), `apps/web/src/components/offers/OfferCards.tsx`, `apps/web/src/components/ratings/**`, `apps/web/src/components/recommend/RecommendedWorkerCard.tsx`, `apps/web/src/components/find-staff/WorkerCard.tsx`, `packages/ui/src/i18n/es-PR.ts`, `tests/acceptance/src/matrix.ts`
- **Steps:**
  1. `Avatar`: the photo (`<img>` 40 px, `alt` = name, `loading="lazy"`, `referrerPolicy="no-referrer"`) or initials on a neutral circle when `photoUrl` is null or fails to load.
  2. Owner offer/application card: avatar, "Sofía T.", rating "★ 4.8 (12)" or "Nuevo", position chips (Spanish labels); "Trabajador" stays only as the fallback when `worker` is null.
  3. Same avatar on matches in "Turnos y calificaciones", "Cubrir turnos" (RecommendedWorkerCard) and "Buscar personal" (WorkerCard).
  4. Matrix row **E34 · Owner reviews an applicant: name, rating, positions and photo; never the phone** and its test.
- **Verify:** component tests (photo, initials fallback, "Nuevo" with zero ratings, no phone text); E34 green; demo: Sofía's photo on Carmen's applications list.

### T1102 · HAIKU · "Usar mi foto de Google" (opt-in)
- **Depends on:** T1100
- **Files:** `apps/web/src/components/me/profile/**`, `apps/web/src/app/(dashboard)/me/profile/page.tsx`, `packages/ui/src/i18n/es-PR.ts`
- **Steps:**
  1. Mi perfil shows the current photo (Avatar) at the top.
  2. When the signed-in user has a Google `User.image`, show "Usar mi foto de Google"; the Server Action re-checks `requireUser`, reads the image from the session user (never from the form), and saves it as `photoUrl`. "Quitar foto" sets it to null.
  3. Nothing is copied automatically at sign-in.
- **Verify:** action tests (no Google image → button hidden and action refuses; the client cannot pass its own URL); profile test for "Quitar foto".

### T1103 · HAIKU · Restaurant logos on gigs
- **Depends on:** —
- **Files:** `apps/web/src/components/gigs/GigCard.tsx`, `apps/web/src/app/(public)/gigs/[id]/**`, `apps/web/src/components/recommend/RecommendedPostingCard.tsx`, `apps/web/src/components/public/RestaurantPublicView.tsx`
- **Steps:** use `Avatar` (or a square variant) with `PostingDto.restaurant.logoUrl`, restaurant initials as fallback, on the gig board, the gig page and "Para ti"; the public restaurant page uses the same fallback.
- **Verify:** component tests for logo and fallback; `pnpm turbo run lint test typecheck --filter=@mesero/web`.

### T1104 · OPUS · Photo and logo uploads (private Vercel Blob)
- **Depends on:** T1100, T1101
- **Files:** `packages/env/src/index.ts`, `apps/web/src/server/uploads/**` (new), `apps/web/src/app/api/images/**` (new), `apps/web/src/components/me/profile/**`, `apps/web/src/app/(dashboard)/restaurants/[id]/settings/**`, `docs/{env,deploy,security-review}.md`
- **Decision (owner, 2026-12-04):** the store is **private** (`mesero-blob`, see `docs/deploy.md` §8): no image or schedule is reachable by URL alone. Only `mesero-web` holds `BLOB_READ_WRITE_TOKEN`.
- **Steps:**
  1. `BLOB_READ_WRITE_TOKEN` (web only, Sensitive) through `@mesero/env`; optional in development (uploads disabled without it).
  2. Upload Server Actions (re-check `requireUser`; logo also `requireMembership(OWNER)`): JPEG/PNG/WebP/AVIF by magic bytes, ≤ 2 MB, re-encoded to 512 px WebP (strips metadata), stored under a random pathname (`photos/<uuid>.webp`, `logos/<uuid>.webp`) with `access: 'private'`; the old blob is deleted on replace; per-user rate limit.
  3. Stored value: `photoUrl` / `logoUrl` hold the app's own image route, `https://<web host>/api/images/<kind>/<uuid>` (the web host joins `IMAGE_URL_HOSTS`); the Blob URL never leaves web.
  4. `GET /api/images/[kind]/[id]`: signed-in users only (no session → 404); worker photos only to the worker, and to OWNER/MANAGER of a restaurant that has an offer, application or match with that worker or finds the worker in Buscar personal/Cubrir turnos (discoverable); logos to any signed-in user. Streams the blob with `Cache-Control: private, max-age=300`, `X-Content-Type-Options: nosniff`, `Content-Type: image/webp`. Signed-out visitors (public gig board, `/r/<slug>`) see initials.
  5. "Subir foto" on Mi perfil (phone-only users get a photo too), "Logo" on restaurant settings (Core update → `core.restaurant.updated` carries `logoUrl`).
  6. Security review entry: private store, access matrix above, no token outside web.
- **Verify:** upload tests with a fake Blob client (type by magic bytes, size, membership, old blob deleted); image route tests (signed out → 404, unrelated owner → 404, worker self → 200, related owner → 200, logo any signed-in → 200); matrix row **E35** (owner uploads a logo; signed-in workers see it on the gig board, signed-out visitors see initials) and its test.

### T1105 · HAIKU · Pago automático (automatic payment per worker)
- **Depends on:** T1100 (`worker` summary on `MatchDto`), T1101 (`Avatar`)
- **Files:** `apps/payments/prisma/{schema.prisma,migrations/20261211000000_auto_pay/**}`, `packages/contracts/src/api/payments.ts`, `apps/payments/src/domain/payments/{payments.ts,auto-pay.ts,reads.ts}`, `apps/payments/src/server/events/consumer.ts`, `apps/payments/src/app/api/v1/auto-pay/route.ts`, `apps/web/src/server/clients/{actor.ts,payments.ts}`, `apps/web/src/components/payments/{actions.ts,AutoPayCard.tsx}`, `apps/web/src/app/(dashboard)/payments/[restaurantId]/page.tsx`, `packages/ui/src/i18n/es-PR.ts`, `docs/payments.md`
- **Decision (owner, 2026-12-04):** the restaurant OWNER picks Apagado (default) / Todos los trabajadores / Trabajadores seleccionados on Pagos. When it applies to the worker of a completed match, the proposed hours are confirmed and charged right away through the **same** confirm-and-charge path as "Confirmar horas" (no second charging path). It applies only to matches completed after it is turned on.
- **Steps:**
  1. Additive migration: `auto_pay_setting` (`restaurant_id` PK, `mode` enum `OFF | ALL | SELECTED`, `updated_by`, `updated_at`; no row = OFF), `auto_pay_worker` (`restaurant_id`, `worker_user_id`, composite PK, `added_at`), `payment.auto_paid boolean not null default false`.
  2. Contracts: `AutoPayMode`; `AutoPaySettingDto = { mode, workerUserIds, hasPaymentMethod, updatedAt }`; `PutAutoPayBody = { mode, workerUserIds? }` (SELECTED needs 1–500 ids, OFF/ALL forbid ids); `ChargesDto.items[].autoPaid` (default false). No new event.
  3. `auto-pay.ts`: get (`payments:read`, tenant = restaurantId else `FORBIDDEN_TENANT`); put (new scope `payments:autopay`, tenant check; ALL/SELECTED refused with 422 `fields.paymentMethod='required'` when the restaurant has no saved card; SELECTED ids must have a Payment row at that restaurant); upsert setting + replace worker rows in one `paymentsTx`; never touches existing payments.
  4. `createFromMatch`: set `autoPaid` on create only (upsert keeps `update: {}`), from the setting and worker rows, inside the consumer transaction.
  5. Extract `confirmAndCharge(deps, p, minutes?, reason?)` = `confirmWith` + `charge` (the pair `confirmPayment` runs) and use it from `confirmPayment`, `autoConfirm` and the new path.
  6. Consumer: after `consumeOnce` returns processed or duplicate, `autoPayCompleted(deps, matchId)` runs only when `autoPaid && status=PENDING && confirmedAt=null && disputedAt=null`; VALIDATION/CONFLICT leave it PENDING for the owner (same rule as auto-confirm); other errors rethrow so QStash redelivers (verify the ingest route returns 5xx on throw). Stripe is called after the transaction commits; idempotency key `mesero:charge:<id>:<attempt>` as today.
  7. Failure keeps the existing FAILED path (`payments.charge.failed` → Marketplace PaymentHold; the worker is still paid per T3). No new failure path. **Known gap (follow-up card, not here):** no owner notification on charge failure exists yet (Notifications templates only cover payouts).
  8. Web: `restaurantScopes('OWNER')` adds `payments:autopay` (MANAGER/STAFF do not); client `autoPay` / `setAutoPay`; Server Action `setAutoPayAction` re-checks `requireUser` + `requireMembership(OWNER)`, validates ids against the worker list read from Payments.
  9. Worker checklist: distinct workers from the restaurant's charges joined to the `worker` summary from marketplace matches (`role=restaurant`); Avatar, name, "Trabajó N turnos". Both lists are capped at 200 today: note it in the UI code and docs.
  10. `AutoPayCard` on Pagos for OWNER only; disabled with a link to add a card when none; charged rows with `autoPaid` show a "Pago automático" badge. Copy in `es-PR.ts`.
  11. `docs/payments.md`: decision row, P1 sets `autoPaid`, the automatic P2 path, interaction with disputes (dispute window unchanged; dispute on an auto-paid payment records and alerts, moves no money).
- **Verify:** payments tests with the Stripe fake: OFF → PENDING, no Stripe call; ALL → one charge (key `:0`), SUCCEEDED, ledger balanced, one transfer, redelivered event (same and new event id) charges nothing more; SELECTED → listed worker auto-paid, unlisted not; setting changed after completion leaves existing payments alone; enabling without a card → 422, nothing saved; declined card → FAILED + `payments.charge.failed` + worker transfer still created; MANAGER token → 403 on PUT, tenant mismatch → `FORBIDDEN_TENANT`. Web: card hidden for MANAGER/STAFF, action refuses MANAGER. `prisma migrate diff` empty; matrix row **E36** green; payments + web + contracts green.

### T1106 · HAIKU · Notify the owner when a charge fails
- **Depends on:** T1105 (`payment.auto_paid`, the automatic P2 path)
- **Files:** `packages/contracts/src/events.ts`, `apps/web/src/actions/restaurants.ts`, `apps/web/src/server/events/core-events.ts`, `apps/web/src/server/hiring/service.ts`, `apps/workforce/src/server/events/consumer.ts`, `apps/payments/src/domain/payments/payments.ts`, `apps/notifications/prisma/{schema.prisma,migrations/20261207000000_restaurant_owner/**}`, `apps/notifications/src/domain/{templates.ts,notify.ts}`, `apps/notifications/src/acceptance/E37.test.ts`, `docs/payments.md`
- **Decision (owner, 2026-12-04):** when a restaurant's charge fails, every active OWNER is told on their enabled channels (push, then SMS, as the preference system allows). Automatic charges say so. No worker, phone or card in the text.
- **Steps:**
  1. Contracts (additive): `Membership` payload gets optional `role`; `payments.charge.failed` gets `autoPaid` (default false) and optional `shiftEndAt`. Old events still parse.
  2. Core: the owner created with a restaurant emits `core.membership.activated` with `role: 'OWNER'` (`emitOwnerActivated`; it did not emit before). Hiring's membership events carry `role`.
  3. Workforce ignores OWNER memberships: owners are not on the roster, so its behaviour does not change.
  4. Payments `fail()` puts `autoPaid` and `shiftEndAt` on `payments.charge.failed` (`cents` is already the whole charge).
  5. Notifications: additive table `restaurant_owner` (membership, restaurant, user, active), written from `core.membership.activated/ended` with role OWNER (no message to the owner). `payments.charge.failed` goes to the restaurant's active owners, read from that table when the event arrives: template `payment.auto_charge_failed` or `payment.charge_failed`, urgent, link `/payments/<restaurantId>`, es-PR copy in `templates.ts`.
  6. Dedupe: `consumeOnce` by event id (a redelivery is `duplicate`), and the `(eventId, userId, channel)` unique key.
  7. `docs/payments.md` §5.3a: the known-gap sentence is replaced; §9 names the owners as the recipients.
- **Verify:** notifications: automatic vs plain wording, owner-only recipients, no phone or card digits in text, redelivery sends once, a deactivated owner is not told (matrix row **E37**); payments: `charge.failed` carries `cents`, `autoPaid`, `shiftEndAt`; `prisma migrate diff` for notifications empty; contracts, payments, notifications, workforce and web green. **Not covered:** owners of restaurants created before this card have no `restaurant_owner` row until a backfill, so they are not told.

**Done when:** an owner can see who is applying (name, rating, positions, photo) and gig cards show the restaurant's logo; workers choose their own photo; an owner can turn on Pago automático.

---

## M12 — Visual redesign: Puerto Rican warmth (from `future design/`, 2026-12-04)

Source: `future design/meseroPR-style-guide-illustrated.md` (tokens, type, forms, calendar, illustration),
`future design/MeseroPR-parallax-handoff.md` (homepage story and parallax) and four mockups (homepage hero, sign-up,
weekly schedule, the full "Warm Puerto Rican Bistro Prep" illustration). Rule from both docs: **keep routes, copy,
data and workflows**; change the look. Strongest brand on public pages, calm operational screens. Brand casing stays
`COMPANY_INFO.name` (**MeseroPR**). The mockups are direction, not spec, where they contradict the app:
- Sign-up mock shows name/email/password: the app keeps **Google + phone OTP** (no passwords, no email collection);
  only the look and the "Busco turnos / Tengo un restaurante" choice (a routing hint after sign-in) are taken.
- Schedule mock shows "Resumen / Turnos / Equipo / Configuración": the sidebar maps to **existing routes only**.
- Status pills map to existing states only: Abierto = no assignee, Confirmado = ASSIGNED (published), Pendiente =
  DRAFT (not yet published), Cancelado = CANCELLED.
- Logo marks (hibiscus / flag swoosh) are not supplied as vector assets: use a text wordmark ("Mesero" ink, "PR"
  flag red) until an SVG is provided.

### T1200 · OPUS · Design tokens, fonts and base controls
- **Depends on:** —
- **Files:** `apps/web/tailwind.config.*`, `apps/web/src/app/{layout.tsx,globals.css}`, `packages/ui/src/**` (shared tokens if any), `packages/scheduler-ui/src/styles.css`, `apps/web/src/components/common/**`
- **Steps:**
  1. Tokens from the style guide as Tailwind theme colors (canvas `#FFF7EA`, surface, warm `#F5E9DB`, ink `#142747`, muted `#525E70`, divider `#E5D9CA`, control `#81766B`, flag `#BF222B`/hover `#9F1B24`, cobalt `#1D46AD`/hover `#163786`, terracotta `#C56E55`) plus the four status pill pairs; radii 10 px controls / 16 px panels; soft shadows.
  2. Fonts with `next/font/google`: Fraunces 650–700 (display, public headings) and Instrument Sans (UI), fallbacks Georgia / system sans; tabular numerals utility for times; `lang="es-PR"`.
  3. Base controls: input min height 48 px, label above, help/error below and linked (`aria-describedby`), 2 px cobalt focus outline with 2 px offset everywhere (incl. over illustrations); buttons: `primary` (cobalt), `marketing` (flag red), `outline` (navy), `danger` (red, destructive only); `StatusPill` component (text label always present, color supplementary).
  4. A contrast test: every text/background token pair used by the components ≥ 4.5:1 (computed in Vitest, fails the build).
- **Verify:** contrast test green; existing web tests green (class changes only); visual check of one form at 360/768/1280 px.

### T1201 · OPUS · Homepage story with restrained parallax
- **Depends on:** T1200
- **Files:** `apps/web/src/app/(public)/page.tsx`, `apps/web/src/components/home/**` (new), `apps/web/public/brand/**` (new), `scripts/brand/hero-images.mjs` (new), `packages/ui/src/i18n/es-PR.ts`
- **Steps:**
  1. Hero art: `future design/Warm Puerto Rican Bistro Prep.png` → AVIF + WebP at 640 / 960 / 1600 px (sharp script, committed outputs), explicit dimensions, `priority` only for the hero; Spanish alt "Equipo de un restaurante puertorriqueño preparando el salón para el servicio."
  2. Sections per the handoff, in order, with anchors and scroll margins: `#inicio` (split hero ~45/55, headline with one red accent word, "Busco personal" flag-red → sign-in, "Busco turnos" outline → gigs; copy from `home.*`), `#que-es` (heading built from `COMPANY_INFO.name`, `COMPANY_INFO.description`, "Vista de ejemplo" mini calendar + open-shift card with clearly labeled sample data), `#como-funciona` (`about.howTitle` + three steps), `#funciones` ("Para restaurantes" / "Para trabajadores"), `#propinas` (navy band, three tip-policy cards, sample rate, "Las propinas se manejan fuera de la app."), closing band (`COMPANY_INFO.tagline`, sign-in + gigs).
  3. Parallax: content in normal flow; only decorative layers move (`transform` only, backdrop ≤ 20 px, foreground ≤ 36 px), CSS scroll-driven animation (`view()` timeline) when supported, else static; off on narrow screens and with `prefers-reduced-motion`; decorative layers `aria-hidden`, empty alt; no scroll hijacking, no horizontal overflow.
  4. New copy only for new headings/labels/alt text, in `es-PR.ts`.
- **Verify:** component tests (section order, anchors, links resolve to existing routes, reduced-motion → no transform classes); Playwright screenshots at 360 / 768 / 1280 px with and without reduced motion; Lighthouse a11y ≥ 95 on `/`.

### T1202 · HAIKU · Public shell and sign-in look
- **Depends on:** T1200
- **Files:** `apps/web/src/components/{Header,Footer}/**`, `apps/web/src/app/(auth)/**`, `apps/web/src/components/auth/**`, `packages/ui/src/i18n/es-PR.ts`
- **Steps:** slim cream header with the wordmark, "Gigs", account links (existing AccountLinks), flag-red "Entrar"; footer on warm cream. Sign-in: split layout (form left on ivory, illustration crop right, hidden on mobile), "Iniciar sesión" heading in Fraunces, Google button + phone OTP unchanged, terms checkbox unchanged; optional "Busco turnos / Tengo un restaurante" toggle that only sets where to go after sign-in (`/gigs` vs `/restaurants`), stored client-side, never sent to the server.
- **Verify:** existing auth tests green; new test for the redirect hint; screenshots at 360 / 1280.

### T1203 · OPUS · Weekly schedule: team-by-day week view
- **Depends on:** T1200
- **Files:** `packages/scheduler-ui/src/**`, `apps/web/src/components/schedule/**`, `apps/web/src/app/(dashboard)/schedule/[restaurantId]/page.tsx`, `packages/ui/src/i18n/es-PR.ts`
- **Steps:**
  1. New default **week view** as in the mockup: rows = staff ("Ana R. · Mesera"), plus "Sin asignar" for open shifts; columns = the seven days with today highlighted (pale blue column, cobalt date chip); each cell lists shift cards (time range in tabular numerals, then `StatusPill`). Toolbar on warm cream: ‹ range › "Hoy", role filter ("Todos los roles"), primary "Nuevo turno" on the opposite side. Header row sticky on scroll.
  2. The existing 24-hour timeline stays available as "Vista por horas" (toggle) with its drag interactions; the week view edits by click/keyboard: Enter on a card opens the existing shift editor (date, start, end, position, assignee); Enter on an empty cell creates a shift for that person/day. Selected card: cobalt outline.
  3. Mobile (< 768 px): the existing Agenda view, restyled with the same cards and pills.
  4. Publish week / copy previous week keep working from the toolbar.
- **Verify:** scheduler-ui tests for the grid (rows, Sin asignar, today column, pills text without color), keyboard create/edit, filter; existing Playwright scheduler suite green; matrix row **E38** and its test.

### T1204 · HAIKU · Signed-in shell and form pass
- **Depends on:** T1200
- **Files:** `apps/web/src/app/(dashboard)/layout.tsx`, `apps/web/src/components/Layout/**`, forms under `apps/web/src/components/**`
- **Steps:** navy sidebar on desktop (existing destinations only: Mis restaurantes, Turnos/Horario, Equipo, Pagos, Configuración for owners; Mis turnos, Disponibilidad, Calendario, Perfil, Pagos for workers), collapsible top bar on mobile; compact warm page header with title + the page's existing primary action; forms on white panels over ivory with the T1200 controls; no textures behind forms or grids.
- **Verify:** layout tests (links per role, active state), sign-out still present; screenshots of one owner and one worker page.

### T1205 · HAIKU · Visual acceptance pass
- **Depends on:** T1201, T1202, T1203, T1204
- **Files:** `apps/web/e2e/**`, `tests/acceptance/**`, `docs/plan/design.md` (new)
- **Steps:** Playwright screenshots of `/`, `/login`, one form, the schedule at 360 / 768 / 1280; axe checks (contrast, focus visible, labels); reduced-motion and no-JS runs of `/`; empty/error/loading/disabled/selected states where they exist; `docs/plan/design.md` records the tokens and the mockup-vs-app decisions above. Matrix row **E39** ("homepage readable with reduced motion and without JS") and its test.
- **Verify:** all screenshots reviewed by the owner; axe clean; E38, E39 green.

### T1206 · OPUS · Role-based navigation from a table
- **Depends on:** T1204
- **Files:** `apps/web/prisma/schema.prisma`, `apps/web/prisma/migrations/<ts>_nav_link/`, `apps/web/src/server/nav/**` (new), `apps/web/src/app/(dashboard)/layout.tsx`, `apps/web/src/components/Layout/AppShell.tsx`, `packages/ui/src/i18n/es-PR.ts`, `docs/plan/design.md`
- **Steps:**
  1. Table `core.nav_link` (owner decision 2026-12-04: the sidebar links come from the database and are queried by the user's type): `id`, `audience` enum (`OWNER` = owner or manager membership, `EMPLOYEE` = staff membership, `WORKER` = anyone with a worker profile / gig work, `ANY` = every signed-in user), `scope` (`GLOBAL` or `RESTAURANT`; restaurant links use the `{restaurantId}` placeholder in `href`), `label_key` (an es-PR i18n key, never free text), `href` (internal path: CHECK starts with `/` and not `//`), `icon` (lucide name from an allow-list), `sort_order`, `enabled`, `feature_flag` (nullable, e.g. `SUBSCRIPTION_REQUIRED` for Facturación). The default rows are inserted in the migration itself (deploy-safe, no seed dependency), e.g. OWNER: Horario, Equipo, Cubrir turnos, Buscar personal, Pagos, Configuración (restaurant scope); EMPLOYEE/WORKER: Mis turnos, Disponibilidad, Calendario, Mi perfil, Pagos/Ganancias (only pages that exist); ANY: Mis restaurantes; Facturación behind its flag.
  2. `server/nav/links.ts`: `navFor(userId, currentRestaurantId?)` resolves the user's types from memberships (`ACTIVE` only: OWNER/MANAGER → OWNER links for those restaurants, STAFF → EMPLOYEE) and the worker profile (→ WORKER), queries `nav_link` with `audience IN (...)` and `enabled`, applies flags, fills `{restaurantId}` only with a restaurant the user actually owns/manages (current one from the URL if it is theirs, otherwise their only one; with several and none current, restaurant links are grouped under each restaurant name), drops rows whose `label_key` or icon is unknown (logged once, no crash). Cached per request (`react` `cache`).
  3. AppShell renders groups ("Mi restaurante: La Placita", "Mi trabajo"), active state by longest matching prefix, same mobile menu. Links are navigation only: every page keeps its own `requireMembership` / `requireOwner` checks.
  4. A user who is both (owner of one restaurant and staff elsewhere) sees both groups.
- **Verify:** unit tests for `navFor` (owner only, employee only, worker only, both, manager, ended membership sees nothing of that restaurant, flag off hides Facturación, `{restaurantId}` never filled with someone else's restaurant, unknown key dropped); DB test with the real migration (`CORE_TEST_DATABASE_URL`); layout tests; drift check empty; matrix row **E40**.

### T1207 · HAIKU · Convert the remaining forms
- **Depends on:** T1204
- **Files:** the forms T1204 left (FindStaffFilters, GigFilters, PostingForm, PostingCancelButton, OfferWorkerControl, OfferResponseButtons, ApplyButton, MatchRatingForm, ReportForm, ConfirmHoursForm, PreferencesForm, IcsUploadForm, PhotoSection, LogoSection, PushOptIn, SharingToggles, AcceptTermsForm, MemberActions, AddCommonPositionsButton, restaurant-form tip preview, the Stripe PaymentElement wrapper's surrounding controls), `apps/web/tailwind.config.*`, `apps/web/src/styles/global.css`
- **Steps:** move each to `components/ui` / `Field` / `buttonVariants` (inputs ≥48 px, labels above, errors below and linked, cobalt primary, outline cancel, destructive only for destructive actions, StatusPill for statuses); keep names, ids, actions, validation, copy and test ids; then remove `@tailwindcss/forms` and any leftover `indigo`/`gray-900` button styles once no native control depends on them.
- **Verify:** existing tests green (update class assertions only, never weaken); a grep test that no `bg-indigo-` / `@tailwindcss/forms` remains; axe e2e still clean.

### T1208 · OPUS · Core keeps a copy of who has a worker profile
- **Depends on:** T1206
- **Files:** `packages/contracts/src/events.ts`, `apps/marketplace/src/domain/profile/profile.ts`, `apps/marketplace/src/server/events/bus.ts`, `apps/web/prisma/{schema.prisma,migrations/<ts>_worker_profile_ref/}`, `apps/web/src/server/events/**` (consumer), `apps/web/src/server/nav/links.ts`, `apps/web/prisma/demo-backfill.ts` or `scripts/demo/workers.mjs`
- **Steps:**
  1. Owner decision (2026-12-04): Core records whether a user has a worker profile, so the sidebar knows workers without guessing. New event `marketplace.profile.updated` `{ userId, hasProfile: true, discoverable?: boolean }` (ids and flags only, no name, phone or photo), enqueued in the same transaction as every profile create/update (aggregate = the profile, version from the profile row), routed to `core` only.
  2. Core table `core.worker_profile_ref` (`user_id` PK, `updated_at`), upserted by a `consumeOnce` consumer on Core's existing events ingest route.
  3. `navFor`: WORKER = has a `worker_profile_ref` row, or has no OWNER/MANAGER membership (new users still reach Mi perfil to create one). Drop the booking/photo heuristic.
  4. Demo: existing demo profiles get a row (re-PUT through `scripts/demo/workers.mjs` when the apps run, or a demo-only backfill) — document which.
- **Verify:** contracts test (payload has no personal data), marketplace test (event enqueued on create and update, same transaction), Core DB consumer test (upsert, duplicate, stale), `navFor` tests updated (owner with a profile sees worker links; owner without does not), drift checks empty for core, E40 still green.

### T1209 · OPUS · Red tones for Bloquear / Revocar; drop @tailwindcss/forms
- **Depends on:** T1207
- **Files:** `apps/web/src/components/ui/button.tsx`, BlockButton, FeedPanel, `apps/web/tailwind.config.ts`, `apps/web/package.json`, `pnpm-lock.yaml`
- **Steps:** owner decision: both are destructive, in different tones of red. Bloquear (affects a person) = solid `destructive` (#BF222B, white text); Revocar enlace = new `destructive-soft` variant (Cancelado pill pair: #FBE9E8 background, #9B242A text and border). Remove `@tailwindcss/forms` with a lockfile diff limited to that package.
- **Verify:** contrast test covers the new pair; button and component tests; full check.

**Done when:** the homepage, sign-in, schedule and app shell follow the style guide at desktop and mobile widths, with every workflow unchanged.

## M13 — Fixes from the full demo run (2026-12-05)

Found while recording the full DEMO.md run (sections A–F). Each card is small and independent unless noted.

### T1300 · OPUS · Gig shifts stay visible on the week schedule
- **Depends on:** —
- **Files:** `packages/scheduler-ui/src/week/{model.ts,WeekGrid.tsx}`, `apps/web/src/components/schedule/**` (data loader), workforce read of shifts/staff if the loader filters gig staff
- **Steps:** an accepted gig assigns the shift to the worker's gig `staff_ref` (source `GIG`), but the week grid only builds rows for roster members, so the shift vanishes (seen: 5:15 gig assigned to Sofía, not on the board). Add a "Gigs" group below the roster with one row per gig worker who has a shift that week (display name "Sofía T.", the public card name), read-only drag/edit like other GIG shifts. Hours view and day totals include them.
- **Verify:** model test (GIG shift of a non-roster worker gets a row; empty week shows no Gigs group), WeekGrid render test, E38 still green.

### T1301 · HAIKU · Owner sees when a booking fails
- **Depends on:** —
- **Files:** `apps/marketplace/src/domain/**` (offer/application read: expose the match status/failure reason), `packages/contracts/src/**` (DTO field), `apps/web/src/components/offers/**`
- **Steps:** after "Aceptar", a `match.failed` (e.g. `WORKER_BUSY`) reopens the posting, but the application still reads "Aceptada". Show "No se pudo asignar: la persona ya tiene un turno a esa hora" (WORKER_BUSY) or a generic "No se pudo asignar" for other reasons, and the posting stays "Abierto". The worker's "Mis solicitudes" shows the same state. No personal data in the reason.
- **Verify:** contract test, marketplace read test (FAILED match maps to the new state), offers component test with WORKER_BUSY.

### T1302 · HAIKU · "Ver teléfono" for booked gig workers
- **Depends on:** —
- **Files:** `apps/web/src/components/offers/**` (accepted application card) and/or `apps/web/src/components/ratings/RestaurantRatings.tsx`, reuse `components/team/RevealPhoneButton.tsx`
- **Steps:** bookings already create a `BOOKING` contact grant (expires 7 days after the shift ends), but the button only exists on Equipo. Show `RevealPhoneButton` on the accepted booking card while a live grant exists (ask Core for "has live grant" without the phone; the phone still only comes from `revealPhone`, logged in `ContactAccessLog`). Hide it once the grant expires.
- **Verify:** component test (shown with a live grant, hidden without), authz test unchanged (no other path returns a phone), E-row for contact grants still green.

### T1303 · OPUS · Worker payout after a failed charge: visible, alerted, demo-ready
- **Depends on:** —
- **Files:** `apps/payments/src/domain/payments/{gateway.ts,payments.ts}`, `apps/payments/src/lib/**` (logging), `scripts/demo/setup.mjs`, `DEMO.md`, `docs/payments.md`
- **Steps:**
  1. `createTransfer` turns every Stripe error into `GatewayUnavailableError`, so a rejected transfer (seen: `balance_insufficient`, test platform had $0 available) is held silently until reconcile. Split real outages from Stripe rejections: log the Stripe error code (no amounts tied to people, no account ids in plain logs), keep the payment held, and after N reconcile attempts emit `payments.alert.raised`. Worker earnings keep "En proceso".
  2. **Idempotency key per attempt.** Stripe stores the result of a request under its idempotency key, errors included, for 24 h. The transfer key is `mesero:transfer:<paymentId>` with no attempt, so after one `balance_insufficient` every retry replays the same error, even once funds are available (seen in the run: still stuck after a top-up, a manual reconcile and the restaurant's successful re-charge; the re-charge also changes `source_transaction`, which would conflict with the stored request). Add `transfer_attempt` to the payment (migration, backward compatible), use `mesero:transfer:<id>:<attempt>` (like charges), and bump it only after a Stripe *rejection*, never after a network error (a network retry must reuse the key so it can never pay twice).
  3. **Posting blocked by a payment hold.** `POST /postings` answers 402 `PAYMENT_REQUIRED` while the restaurant has a failed charge, but the owner sees "No pudimos crear el turno ahora." Map 402 to "Tienes un cobro pendiente. Actualiza tu tarjeta en Pagos para publicar turnos." with a link to Pagos.
  4. Demo: setup tops up the test balance with `pm_card_bypassPending` (test keys only, refuses `sk_live_`), and DEMO.md E6 says the payout needs available platform funds.
- **Verify:** gateway test (outage vs rejection), payments DB test (held → rejection bumps the attempt → next reconcile pays with the new key; network error keeps the key; alert after N), offers form test for 402, setup refuses live keys, drift check empty for payments.

### T1304 · HAIKU · Small polish from the run
- **Depends on:** —
- **Files:** `apps/web/src/components/ratings/**` (worker view), `apps/web/src/app/(dashboard)/me/**` layout or notifications page
- **Steps:** (1) the worker's rating card names the restaurant ("La Placita · sábado, 5 de diciembre, 1:00 a. m."); (2) owners without a worker profile don't see the worker sub-tabs (Mis turnos, Mi disponibilidad…) on Notificaciones; reuse `navFor`. ("Vista por horas" moved to T1307.)
- **Verify:** component tests for (1) and (2).

### T1305 · HAIKU · Demo helper: move a gig in time
- **Depends on:** —
- **Files:** `scripts/demo/shift-gig.mjs` (new), `DEMO.md`
- **Steps:** time-based steps (mark worked, auto-pay) wait for a shift to start. `node scripts/demo/shift-gig.mjs --minutes -60 [--shift <id> | --from HH:MM]` moves the gig's times in `workforce.shift`, `marketplace.posting` and the worker's `calendar.occupancy_block` in one transaction, earliest first (no-overlap constraint). Refuses any database other than `mesero_demo` on localhost. DEMO.md E3/E5/E6 use it; note that Git Bash `date` has no `America/Puerto_Rico` zone (use `node -e` for PR time).
- **Verify:** script dry-run prints the rows it would move; refuses a non-demo URL.

### T1306 · OPUS · "Trabajos para ti": show gigs outside preferences, marked with the reason
- **Depends on:** —
- **Files:** `packages/matching/src/{engine.ts,types.ts}`, `apps/marketplace/src/domain/recommend/recommend.ts`, `packages/contracts/src/**` (RankedPostingDto), `apps/web/src/components/**` (Trabajos para ti), `packages/ui/src/i18n/**`
- **Steps:**
  1. Owner decision (2026-12-05): don't hide a gig because it misses a worker preference; show it marked **"Fuera de tus preferencias"** and say which ones (horario, salario, pueblo, duración, horas por semana, puesto).
  2. Split the worker-side filter: **hard** (still hidden: blocked either way, the worker is already busy at that time / rest gap, posting not open) vs **soft** (shown, flagged): position not in `positions`, town not in `townCodes`, rate below `minHourlyCents`, shift length outside min/max, availability not covering the gap, over `maxHoursPerWeek`. Return `mismatches: ReasonKey[]` per posting (new keys `matching.mismatch.{position,town,rate,shift_length,schedule,hours_cap}`).
  3. Order: gigs within preferences first (current score), then out-of-preference gigs by fewest mismatches, then score. The FILL_GAPS (owner) side keeps its hard filters unchanged.
  4. UI: a "Fuera de tus preferencias" chip plus one short line per mismatch, e.g. "Paga $12.00/h; tu mínimo es $15.00/h", "10 h; tu máximo semanal es 8 h", "Ponce no está en tus pueblos", "Domingo 11:00 a. m.; fuera de tu horario". Optional filter "Solo dentro de mis preferencias".
- **Verify:** engine tests (each soft rule flags and keeps; each hard rule still hides; ordering), marketplace test (DTO carries mismatches, no personal data), component test for the chip and lines, E-row for recommendations updated.

### T1307 · OPUS · Restaurant schedule layout pass (nothing mushed together)
- **Depends on:** T1300 (the Gigs row adds height and rows)
- **Files:** `packages/scheduler-ui/src/week/{WeekGrid.tsx,model.ts}`, `packages/scheduler-ui/src/**` (hours view, styles), `apps/web/src/components/schedule/{ScheduleToolbar,ShiftEditor}.tsx`, `apps/web/tests/e2e/screenshots.spec.ts`
- **Steps:** seen in the run at 1512–1568 px with the sidebar open:
  1. **Week view**: seven day columns plus the name column don't fit, so Sunday is pushed off-screen behind a horizontal scroll and shift chips are cut ("1:45–8:45 p.", "5:25–6:25 a."). Give day columns a minimum width that fits "12:45–10:00 p. m." and a status pill. Keep the name column sticky. Let the grid use the full content width (today it's capped at the narrow page width). Stack chips with a gap when a day has several shifts.
  2. **Shift chip**: time on one line (allow wrapping only between start and end), position and status underneath, no overlap with the "+" add target. Long names in the employee column wrap to two lines instead of colliding with "· Sin puesto" and the weekly hours.
  3. **Toolbar**: date navigation, actions (Copiar semana anterior / Publicar semana / Nuevo turno) and filters (rol, Semana / Vista por horas) sit in three tidy groups that wrap as whole groups, not item by item.
  4. **Vista por horas** (moved from T1304): hour columns get a minimum width with horizontal scroll and a sticky name column, so blocks show their time instead of "M..". Day headers don't overlap their totals ("vie 04 7 h 30 min" ran together).
  5. Same checks at 1024 px and on mobile (the existing day list).
- **Verify:** screenshot spec at 1024, 1280 and 1568 px for both views with a crowded week (several shifts per day, a gig row, long names); a11y spec still clean; E38 green.

**Done when:** a full demo run shows gig shifts on the board, failed bookings and held payouts explained to the owner, and no step needs waiting for the clock.


## M14 — Follow-ups from the DEMO2 recording (2026-12-05)

Found while recording DEMO2.md (run log §3). Each card is small and independent.

### T1400 · OPUS · "Trabajos para ti" counts the worker's own availability
- **Depends on:** —
- **Files:** `apps/calendar/src/**` (availability event), `packages/contracts/src/events.ts` (`calendar.availability.updated`), `apps/marketplace/src/server/events/consumer.ts`, `apps/marketplace/prisma/schema.prisma` (+ migration), `apps/marketplace/src/domain/recommend/recommend.ts`
- **Steps:** Marketplace stores availability only per restaurant it was shared with, so a worker with no team (Luis: Fri–Sun 4 PM–midnight) gets no `schedule` mismatch: `recommendForMe` falls back to "the gap is available" and 11 AM gigs show "Disponible". For the worker's own view, use all of their availability whether or not it is shared: carry the worker's own windows in the event (additive field, backward compatible, no personal data beyond what the event already has) and store them as a row not tied to a restaurant. The owner side (FILL_GAPS, worker cards) keeps using shared rows only. No availability at all still means "unknown, don't flag".
- **Verify:** contract test (new field optional), consumer test (own row stored and replaced; shared rows unchanged), recommend test (gig outside own windows gets `schedule`; owner search ignores the own row), drift check empty for marketplace.

### T1401 · HAIKU · Custom position name on the week grid
- **Depends on:** —
- **Files:** `apps/web/src/server/schedule/**` (week loader), `apps/web/src/components/schedule/**`, `apps/web/src/components/schedule/gaps/group.ts`
- **Steps:** a shift for the custom position "Barista" (code OTHER) reads "Otro" on the chip and in gap groups, because the label comes from `positionCodes[code]`. Use the position's own name when it has one, and the code label only as a fallback.
- **Verify:** loader/component test (custom position shows its name; a standard one keeps the code label).

### T1402 · HAIKU · Sidebar switches right after creating a restaurant
- **Depends on:** —
- **Files:** `apps/web/src/actions/restaurants.ts` (create), `apps/web/src/server/nav/**`, the dashboard layout
- **Steps:** after "Crear restaurante" the sidebar keeps the worker menu ("Mi trabajo") until the next navigation. Revalidate the layout (`revalidatePath('/', 'layout')` or redirect to the new restaurant) so it shows "Mi restaurante: <nombre>" at once.
- **Verify:** action test (layout revalidated / redirect target), nav test unchanged.

### T1403 · HAIKU · Applying before payouts are set up points to Pagos
- **Depends on:** —
- **Files:** `packages/ui/src/i18n/es-PR.ts`, `apps/web/src/components/gigs/**` (apply button), `apps/web/src/components/offers/**` (offer accept), `/me/profile`
- **Steps:** a new worker's first "Aplicar" (and "Aceptar" on an offer) stops at "Antes de aplicar, configura tus pagos." with no way forward. Add a link "Configurar pagos" to `/me/payouts` next to the message, and a short note on Mi perfil while payouts are not set up.
- **Verify:** component tests (link shown on PAYOUTS_NOT_ENABLED; profile note shown only without payouts).

**Done when:** a DEMO2 rerun needs no workaround for availability, position names, the sidebar or payouts.


## M15 — Location for hired workers, busy check on apply, DEMO3 (2026-12-05)

Owner requests after DEMO2. Each card is independent.

### T1500 · OPUS · Restaurant location (pin or full address) shared with hired workers
- **Depends on:** —
- **Files:** `apps/web/prisma/schema.prisma` (+ migration), `apps/web/src/components/Forms/{RestaurantForm.tsx,restaurantSchemas.ts}`, `apps/web/src/actions/restaurants.ts`, `apps/web/src/server/authz/**` (new `revealLocation`), worker views (Mis turnos shift detail, accepted application in Mis solicitudes), `packages/ui/src/i18n/es-PR.ts`, `docs/security-review.md`
- **Steps:**
  1. **Owner input** (Configuración and Crear restaurante): a map pin *or* the full address. Required: one of the two. Full address = `addressLine` (exists), optional second line, ZIP, plus the municipio already stored. Pin = `latitude`/`longitude` (Decimal, nullable), set by dropping/dragging a pin on a small map (Leaflet + OpenStreetMap tiles, no API key; settings page only, low volume) or "Usar mi ubicación actual" (browser geolocation). Validate the pin is inside Puerto Rico's bounding box. Migration is additive and nullable.
  2. **Privacy**: address and pin stay PRIVATE, like the phone: never in public DTOs, events, the gigs board or logs. One read path, `revealLocation(restaurantId)` in `server/authz`, allowed for: owners/managers of the restaurant, active members (staff), and a gig worker with a live booking (CONFIRMED/COMPLETED/PAID match at that restaurant, from booking until 24 h after the shift ends). Everyone else gets nothing (not even "hidden").
  3. **Worker view**: on the booked shift (Mis turnos and the accepted application) show "Cómo llegar": the address text and/or a "Abrir en mapas" link built from the pin (`https://www.google.com/maps/search/?api=1&query=<lat>,<lng>`) or from the address. No embedded map for workers (no tiles needed there).
  4. Public pages (`/r/<slug>`, gig cards) keep showing only the municipio.
- **Verify:** schema/migration drift empty; form tests (pin only, address only, neither → error, pin outside PR → error); authz tests for `revealLocation` (owner, staff, booked worker within window, worker after window, unrelated worker, worker with FAILED match); no address/lat/lng in any contract DTO or event (extend the phone-leak guard test); E-row added for location sharing.

### T1501 · HAIKU · "Ya tienes un turno a esa hora" when applying
- **Depends on:** —
- **Files:** `apps/marketplace/src/domain/offers/offers.ts` (`createApplication`, worker ACCEPT in `respondToOffer`), `apps/marketplace/src/lib/**` (Calendar check-many client, already used by recommend), `packages/ui/src/i18n/es-PR.ts`, `apps/web/src/components/gigs/**`, `apps/web/src/components/offers/messages.ts`
- **Steps:** today a worker can apply to a gig that overlaps a shift they already have; the conflict only appears when the owner accepts (T1301 "No se pudo asignar…"). Check Calendar free/busy for the posting window when the worker applies, and when the worker accepts an offer: if busy, answer 409 `WORKER_BUSY` and create nothing. Web shows "Ya tienes un turno a esa hora." under the button. On the gig detail page, a signed-in worker who is busy sees the same note and a disabled "Aplicar". If Calendar is unreachable, allow the application (the owner-side check at booking still protects), and log it. The owner-side check stays as is (state can change between apply and accept).
- **Verify:** marketplace tests (busy → 409, nothing created; free → created; calendar down → created), web message test, gig detail component test (busy → disabled with the note).

### T1502 · OPUS · DEMO3: running a restaurant's week from Horario
- **Depends on:** T1501 (one step shows it); T1500 optional (the location step is skipped if not merged)
- **Files:** `DEMO3.md` (new), `scripts/demo/setup.mjs` (a `--demo3` seed), `scripts/demo/workers.mjs` if needed
- **Steps:**
  1. **Seed** (demo DB only, same guards as setup): La Placita with ~8 staff across Mesero/a, Bartender, Cocinero/a, Ayudante de mesa, Anfitrión; each with availability shared with La Placita (some partial, one with a day off), the same for the current and the next week (weekly rules); **last week fully scheduled and published** (so "Copiar semana anterior" has something to copy); one staff member with a gig booked elsewhere that overlaps a La Placita slot (to show a conflict).
  2. **Script**, owner-first, focused on Horario: empty week → "Copiar semana anterior" → review by role filter → fix a conflict and an availability clash → "Vista por horas": drag to create, move, resize, drag an open shift onto a person → "Publicar semana" (Pendiente → Confirmado/Abierto; staff notified) → staff side: Mis turnos, Calendario (and the calendar feed subscription) → a staff member can't make it → the shift goes to "Sin asignar" → "Cubrir turnos" (open shifts) → post it as a gig → a gig worker applies (and a busy one gets "Ya tienes un turno a esa hora", T1501) → accept → the Gigs row on the board → "Horas": the week's hours by person, then Pagos for the gig.
  3. Tracker like DEMO2 (status key, run log), and each step lists what to look for. Note gaps found while writing it as M16 candidates rather than fixing them in this card.
- **Verify:** `setup.mjs --demo3 --dry-run` prints what it would create and refuses a non-demo database; a dry read-through of DEMO3.md against the running app (the owner does the recording).

### T1503 · HAIKU · Schedule up to 3 months ahead
- **Depends on:** —
- **Files:** `packages/contracts/src/api/workforce.ts` (shift create/patch), `apps/workforce/src/server/shifts/service.ts` (create, move, copy week), `apps/marketplace/src/domain/postings/**` (gig postings), `apps/calendar/src/server/availability/service.ts` (`PUBLISH_HORIZON_DAYS`), `apps/web/src/components/schedule/**` (week navigation, editor), `packages/ui/src/i18n/es-PR.ts`
- **Steps:** today there is no limit: a shift or gig can be created years ahead. Owner decision (2026-12-05): at most **3 months** forward. A shift or posting may not start after the end of the day 3 calendar months from today (Puerto Rico time). Enforced in Workforce (create, move, resize, copy previous week: shifts past the limit are skipped and counted) and Marketplace (postings); 422 `BEYOND_HORIZON` with "Solo puedes programar hasta 3 meses por adelantado." The week navigation stops at the last week inside the limit and the editor's date picker has a `max`. Calendar's `PUBLISH_HORIZON_DAYS` goes from 60 to 93 so availability is known for the whole range. Existing rows beyond the limit are left alone.
- **Verify:** contract/service tests at the boundary (last allowed day ok, next day refused, PR midnight), copy-week skips and reports, posting refused, calendar publishes 93 days, week nav test.

### T1504 · HAIKU · Horario fixes found while writing DEMO3
- **Depends on:** —
- **Files:** `apps/workforce/src/server/shifts/**`, `apps/notifications/src/**` (shift events), `apps/web/src/components/schedule/**`, `apps/web/src/components/me/**` (Mis turnos), `packages/ui/src/i18n/es-PR.ts`, `scripts/demo/workers.mjs`, `DEMO.md`
- **Steps:** from DEMO3 §4: (1) unassigning a shift must notify the person removed (today `shift.changed` is emitted with the person already gone); (2) drafts must not reach staff before "Publicar semana": no `workforce.shift.assigned` notification for a draft, Mis turnos hides drafts (Calendar may still hold the time); (3) "Copiar semana anterior" skips days already past and reports them; (4) one set of position labels: `POSITION_LABELS` and the schedule's position names agree ("Ayudante de mesa", "Anfitrión/a", "Mesero/a"); (5) `workers.mjs`/DEMO.md weekday comments match Calendar (0 = lunes). Verify each before fixing; note any that turn out to be wrong.
- **Verify:** service/consumer tests per item (removed person notified; draft → no notification, publish → one; copy skips past days with a count), label test, E38 green.

### T1505 · OPUS · Open shift → gig, time off and swaps in the web app, gigs in Mis turnos
- **Depends on:** T1600 (time off on the board) for item 2's board part
- **Files:** `apps/web/src/components/schedule/**`, `apps/web/src/components/fill-gaps/**`, `apps/marketplace/src/domain/postings/**`, `apps/workforce/src/server/{time-off,swaps}/**` (APIs exist), `apps/web/src/app/(dashboard)/me/**`, contracts, es-PR
- **Steps:** (1) "Publicar como gig" on an open schedule shift: creates the posting for that exact shift (no second GIG shift; the open shift becomes the gig's shift, or is closed when the gig is booked), and Cubrir turnos ranks people for open schedule shifts too; (2) web UI for time off (staff request, owner approves/denies) and shift swaps, on the existing Workforce APIs; (3) booked gigs appear in Mis turnos next to membership shifts, with a "Gig" badge.
- **Verify:** action and route tests for each flow, E-row for open shift → gig, DEMO.md §3 D2 recordable.

**Done when:** a booked worker can find the restaurant, a busy worker is told before applying, and DEMO3 is ready to record.


## M16 — Scheduling assistant in Horario (2026-12-05)

Today the matching engine only works for gigs: it ranks gig workers for a posting ("Buscar personal") and gigs for a
worker ("Trabajos para ti"). Horario shows no availability, time off or conflicts while planning, and suggests no one
for a shift; a save is refused only when the person already has an overlapping shift. Owner request: recommend
placing shifts from employees' (and gig workers') availability and preferences.

### T1600 · OPUS · Availability, time off and conflicts on the board
- **Depends on:** T1503 (horizon), not strictly
- **Files:** `apps/web/src/server/schedule/**` (week loader), `apps/calendar/src/**` (owner read of shared availability for the restaurant's staff, if no route exists), `apps/workforce/src/server/time-off/**`, `apps/web/src/components/schedule/{adapter.ts,board/**}`, `packages/scheduler-ui/src/**` (cell shading, conflict reason), `packages/ui/src/i18n/es-PR.ts`
- **Steps:** the board loads, for the visible week, each staff member's availability *shared with this restaurant* and their approved time off. Cells shade the hours a person is available (subtle, not color-only: a text cue on focus/hover). A shift is marked **conflict** with a reason when it is outside the person's availability ("Fuera de su disponibilidad"), on approved time off ("Tiene el día libre aprobado"), or overlaps something else they have ("Ya tiene un turno a esa hora"). Conflicts warn, they don't block (the owner decides); "Publicar semana" lists the conflicts before publishing. Staff who never shared availability show "Sin disponibilidad compartida" and no shading. Only shared data is shown (privacy: no other restaurant names or times, just "ocupado").
- **Verify:** loader test (shared only; unshared → none), adapter tests per conflict reason, board test (shading + reason text, a11y), publish-with-conflicts test, E38 green.

### T1601 · OPUS · Suggested people in the shift editor
- **Depends on:** T1600
- **Files:** `packages/matching/src/**` (new pure `rankStaff`), `apps/web/src/components/schedule/board/{ShiftEditor.tsx,editor.ts}`, `apps/web/src/server/schedule/**`
- **Steps:** when the owner creates or edits a shift (or opens an open shift), the editor shows **Sugeridos**: active staff ranked for that slot. Hard: has the position (or no position yet), not on time off, not busy at that time. Soft, shown as reasons: availability covers the slot, hours already scheduled that week (fewest first; over their weekly maximum flagged), preferred days/times/shift length when the person has a worker profile, rest gap since their last shift. One click assigns. After staff, "Publicar como gig" with the top gig workers from the existing FILL_GAPS ranking (`/fill-gaps`). Reasons reuse the T1306 wording style ("Disponible", "12 h esta semana", "Fuera de su horario preferido").
- **Verify:** engine tests for `rankStaff` (each hard rule excludes, each soft rule orders and explains, ties stable), editor component test (list, reasons, assign), no data from other restaurants in the reasons.

### T1602 · HAIKU · "Sugerir semana": fill the open shifts in one go
- **Depends on:** T1601
- **Files:** `apps/web/src/components/schedule/**` (toolbar action, preview dialog), `apps/web/src/components/schedule/board/actions.ts`, `packages/matching/src/**`
- **Steps:** a toolbar action proposes a person for every unassigned shift of the week, using `rankStaff` and spreading hours fairly (greedy by hardest-to-fill shift first; never over a weekly maximum; no overlaps within the proposal). A preview lists each shift → person with the reason, plus the shifts nobody fits ("Nadie disponible: publícalo como gig"). The owner unticks any row and applies; applied shifts stay **Pendiente** (draft) until "Publicar semana". Nothing is assigned without the preview.
- **Verify:** engine test on a seeded week (fair spread, no overlaps, caps respected, unfillable listed), action test (applies only ticked rows, drafts only), board test for the dialog.

### T1603 · HAIKU · DEMO3 addendum for the assistant
- **Depends on:** T1502, T1600–T1602
- **Files:** `DEMO3.md`
- **Steps:** add the assistant to the DEMO3 script after "Copiar semana anterior": conflicts shown on the copied week, fix one with Sugeridos, "Sugerir semana" for the remaining open shifts, the unfillable one goes to Cubrir turnos. Mark these steps as needing M16.
- **Verify:** read-through against the running app.

### T1604 · HAIKU · Assistant follow-ups (from T1603)
- **Depends on:** —
- **Files:** `apps/workforce/src/server/{time-off,swaps}/**`, `packages/contracts/src/events.ts`, `apps/notifications/src/domain/templates.ts`, `packages/scheduler-ui/src/**` (hourly view), `apps/calendar/src/**` (draft reservations, decision only), `docs/plan/api.md`, date-dependent web tests
- **Steps:** (1) time-off and swap events (requested, approved, rejected, cancelled) through the outbox, and Notifications templates for the requester and the owners/managers (no reason text in the notification); (2) availability shading in "Vista por horas" (and the mobile agenda) like the Semana grid, with the same text cues; (3) decide and document whether Calendar should hold time for draft shifts (today it does; T1504 only silenced notifications and Mis turnos): if not, reserve at publish and release on unpublish, additive event fields only; (4) `docs/plan/api.md`: add `BEYOND_HORIZON` and `WORKER_BUSY`; (5) pin the clock (`vi.setSystemTime`) in web tests that use fixed 2026-12/2027-03 dates against the real clock, so CI doesn't start failing as those dates pass.
- **Verify:** event + template tests per transition, hourly-view shading test with a11y check, the Calendar decision recorded in `docs/architecture.md`, the date-dependent tests pass with the system clock moved a year ahead.

### T1605 · HAIKU · Managers get time-off and swap requests, and can decide them
- **Depends on:** T1604
- **Files:** `apps/notifications/src/**` (restaurant staff read model from `core.membership.*`, recipients), `apps/web/src/app/(dashboard)/schedule/[restaurantId]/requests/**`, `apps/web/src/components/requests/**` (or wherever T1505 put the actions), `apps/web/src/server/authz/**`, the web nav for managers
- **Steps:** owner decision (2026-12-06): MANAGER members are treated like the owner for staff requests. (1) Notifications keeps a read model of each restaurant's ACTIVE OWNER and MANAGER members (from `core.membership.activated/updated/ended` events, additive; backfill from existing events per the outbox/consumeOnce rules) and sends "Nueva solicitud de tiempo libre" / "Nueva solicitud de cambio de turno" to all of them, never to the requester. (2) Web: a manager reaches Horario → **Solicitudes del personal** and can **Aprobar / Rechazar**; check every Server Action allows OWNER or MANAGER of that restaurant (re-checked per call) and that a manager sees the reason like the owner (still never other staff). (3) A manager deciding their own request is refused ("Otra persona del equipo debe decidir tu solicitud"); the owner may decide anyone's.
- **Verify:** consumer/read-model tests (manager added, removed, role changed), recipients test (owner + managers, requester excluded), action tests (manager approves; staff refused; manager's own request refused), page test for a manager.

### T1606 · HAIKU · Tell the person about a conflict on an unpublished shift, clearly
- **Depends on:** T1604
- **Files:** `packages/contracts/src/events.ts` (`calendar.occupancy.conflict`, additive), `apps/calendar/src/**` (emit the shift id, restaurant id, status and times it knows), `apps/notifications/src/domain/templates.ts`, `docs/architecture.md`
- **Steps:** owner decision (2026-12-06): the person **should** be informed when a draft shift (not yet published) clashes in their Calendar. Today they get a generic "Conflicto de horario … Revisa tu calendario" about a shift they can't see. Add optional fields to the conflict event (shift id, restaurant id, status, start/end) and send, for a DRAFT, a clear message: "Hay un turno pendiente de publicar el {día y hora} en {restaurante} que choca con otro compromiso tuyo. El restaurante lo revisará." (their own restaurant's name is fine; never the other commitment's place or owner). Also tell the restaurant's owner and managers (T1605 read model if merged, owner otherwise): "{Nombre} tiene un choque con el turno pendiente del {día y hora}." Published shifts keep today's message. Old events without the fields keep today's message.
- **Verify:** calendar emit test (fields present), template tests (draft → clear message to the person + owner/managers; published → unchanged; old event → unchanged; no other restaurant's name), doc updated.

### T1607 · OPUS · Swap approval must not be announced if the move is rolled back
- **Depends on:** T1604
- **Files:** `apps/workforce/src/server/{swaps,shifts}/**` (reassign saga), `apps/workforce/src/server/requests/events.ts`, `packages/contracts/src/events.ts` (if a compensating event is chosen), `apps/notifications/src/**`, `docs/architecture.md`
- **Steps:** today `workforce.swap.approved` is written in the reassign transaction; if the Calendar commit then fails, the saga reverts shift and swap to PENDING but the event stays in the outbox, so the requester is told "aprobado". Fix so the announced state always matches the final state. Preferred: write `swap.approved` only in the transaction that finalizes the saga after the Calendar commit succeeds (and `swap.rejected`/nothing on revert, per the options already documented in the T1604 section of `docs/architecture.md`); if that's not possible without breaking E-rows, emit a compensating `workforce.swap.reverted` that Notifications turns into "No se pudo completar el cambio de turno. Sigue pendiente." Keep the outbox + consumeOnce rules and stale-version handling.
- **Verify:** saga tests: Calendar commit fails → no `swap.approved` delivered (or approved + reverted, and Notifications sends only the final message); success path unchanged; redelivery idempotent; existing swap and E-row tests green.

**Done when:** an owner can plan a week in Horario seeing who is available, with conflicts flagged and people suggested for each shift.


## M17 — "Ver detalles": photo profiles and cuisine types (2026-12-05)

Owner request: keep today's simple cards for choosing a worker or a restaurant, and add a **"Ver detalles"** link that
opens a full, swipeable profile (Tinder-style browsing, without swipe-to-decide). Profiles gain more photos and the
cuisines a person or restaurant knows. Where things go:

| | Edited in | Seen in "Ver detalles" by |
|---|---|---|
| Worker (gig worker or employee): main photo + **up to 2 more photos**, "Sobre mí", puestos, **tipos de cocina** | Mi perfil (`/me/profile`) | Restaurants: applicant/offer cards (`/offers`), Buscar personal, Cubrir turnos suggestions, Equipo (employees) |
| Restaurant: logo + **up to 2 photos of the place** + **1 menu photo**, description, tip policy, **tipos de cocina** | Configuración (`/restaurants/<id>/settings`) | Workers: gig board (`/gigs`), Trabajos para ti, gig detail, public page `/r/<slug>` |

Privacy stays as today: worker photos are private (only the worker and restaurants allowed to see that worker, the
existing `canViewImage` rule); restaurant photos and menu are like the logo (any signed-in user; the public page
shows them too). Never a phone or street address in any of this (the menu is the owner's own image: the upload form
says not to include personal phone numbers).

**Cuisine list** (`CuisineType`, labels es-PR, editable later): Comida criolla, Comida típica, Comida asiática,
Italiana, Mexicana, Mariscos, Parrilla / asador, Americana / comida rápida, Mediterránea, Vegetariana / vegana,
Panadería y repostería, Desayunos / café, Bar y coctelería, Gastronomía elegante, Fusión. Restaurants pick what
they serve, workers pick what they have experience with (up to 5 each).

### T1700 · OPUS · Cuisine types ("Tipos de cocina") on both profiles
- **Depends on:** —
- **Files:** `packages/contracts/src/{enums.ts,api/core.ts,api/marketplace.ts,events.ts}`, `packages/ui/src/i18n/es-PR.ts`, `apps/web/prisma/schema.prisma` (+ migration: `restaurant.cuisine_types text[]`), `apps/web/src/components/Forms/RestaurantForm.tsx`, `apps/web/src/actions/restaurants.ts`, `apps/marketplace/prisma/schema.prisma` (+ migration: `worker_profile.cuisine_types`, restaurant read model), `apps/marketplace/src/**` (profile PUT/GET, restaurant consumer), `apps/web/src/components/me/profile/**`
- **Steps:** add `CuisineType` (enum) with labels. Restaurant: a "Tipos de cocina" multi-select in Configuración and Crear restaurante (optional, max 5), stored in Core, carried in `core.restaurant.updated` (additive optional field) to Marketplace's restaurant read model, exposed in `RestaurantPublicDto` and `PostingDto.restaurant`. Worker: a "Tipos de cocina que conoces" section in Mi perfil (max 5), stored on the Marketplace profile, exposed in `WorkerProfileDto`, `WorkerCardDto` and `WorkerSummaryDto`. Cards show at most 2 cuisine chips ("+2" for the rest). Migrations additive with `'{}'` defaults.
- **Verify:** contract tests (max 5, unknown value refused), Core action + form tests, consumer test (restaurant cuisines arrive; older events without the field keep `[]`), profile PUT/GET tests, drift checks empty (web, marketplace).

### T1701 · OPUS · More photos: worker gallery, restaurant photos and menu
- **Depends on:** —
- **Files:** `apps/web/prisma/schema.prisma` (`ImageKind`: add `GALLERY` for worker photos, `PLACE` and `MENU` for restaurants; + migration), `apps/web/src/server/uploads/**` (kinds, limits, `canViewImage`, `retireImages` keeping several ids), `apps/web/src/app/api/images/**`, Core restaurant (`place_photo_urls text[]`, `menu_url`), Marketplace profile (`gallery_urls text[]`), contracts (DTO fields with `ImageUrl` and the host list), `apps/web/src/components/me/profile/PhotoSection.tsx`, Configuración ("Fotos y menú")
- **Steps:** workers add up to **2 more photos** next to the main one (reorder, remove; the main photo stays the card photo). Restaurants add up to **2 photos of the place** and **1 menu photo** in a "Fotos y menú" section. Same upload pipeline as T1104 (type/size checks, private Blob, re-encoded, EXIF stripped). Access: `GALLERY` follows the PHOTO rule; `PLACE` and `MENU` follow the LOGO rule. Replaced or removed uploads are retired as today. DTOs: `WorkerProfileDto.galleryUrls`, `WorkerSummaryDto/WorkerCardDto.galleryUrls` (only where the photo itself is visible), `RestaurantPublicDto.placePhotoUrls` + `menuUrl`, `PostingDto.restaurant` the same.
- **Verify:** upload tests per kind (limits: 3rd worker photo / 3rd place photo / 2nd menu refused), access tests (GALLERY hidden from an unrelated restaurant; PLACE/MENU visible to a signed-in worker; signed-out 404), retire keeps the in-use set, drift checks empty, E-row for photo privacy extended.

### T1702 · OPUS · "Ver detalles": the swipeable profile view
- **Depends on:** T1700, T1701 (renders without them: fewer photos, no cuisine chips)
- **Files:** `packages/ui/src/**` (new `ProfileSheet` + `PhotoCarousel`), `apps/web/src/components/{offers,recommend,gigs,team,fill-gaps}/**` (cards), `apps/web/src/app/(public)/r/[slug]/**`, `packages/ui/src/i18n/es-PR.ts`
- **Steps:**
  1. Every worker card and restaurant card keeps its current layout and gets a **"Ver detalles"** link.
  2. It opens a sheet (full screen on mobile, a large dialog on desktop): a photo carousel at the top (swipe, arrows, dots, keyboard ←/→, alt text), then name, rating, puestos, tipos de cocina, "Sobre mí" / description, and for restaurants the tip policy and a "Ver menú" button that opens the menu photo full size with zoom.
  3. **Browse like Tinder, decide with buttons:** swiping the card (or "Anterior" / "Siguiente") moves to the previous/next item of the same list (applicants of a posting, Buscar personal results, gigs on the board). Decisions stay explicit buttons that already exist (Aceptar / Rechazar, Ofrecer turno, Aplicar), never a swipe, so nothing irreversible happens by accident.
  4. Closing returns to the same scroll position; the URL keeps the open item (`?detalle=<id>`) so back/forward works and a link can be shared inside the app.
  5. Accessible: focus trapped in the sheet, Esc closes, carousel announced ("Foto 2 de 3"), swipe has button equivalents, respects reduced motion.
- **Verify:** component tests (carousel keyboard + buttons, list navigation, decision buttons call the existing actions, no swipe decides), a11y spec for the sheet, screenshot spec at mobile/desktop, E-row added.

### T1703 · HAIKU · Cuisine in matching and filters
- **Depends on:** T1700
- **Files:** `packages/matching/src/engine.ts`, `apps/marketplace/src/domain/{recommend,search}/**`, `apps/web/src/components/{gigs,recommend}/**`
- **Steps:** a shared cuisine is a **soft plus**, never a filter that hides: worker side "Cocina criolla, como tu experiencia"; restaurant side "Conoce comida criolla". Small score bump in both rankings. Filters: "Tipo de cocina" on the gig board and in Buscar personal (optional, single select).
- **Verify:** engine tests (shared cuisine adds the reason and orders higher; no cuisine changes nothing), filter tests on both lists.

### T1704 · HAIKU · Demo data and script for the new profiles
- **Depends on:** T1700–T1702
- **Files:** `scripts/demo/setup.mjs` (cuisines and generated placeholder photos for the demo accounts: drawn locally, no downloads), `DEMO3.md` (Parte 2; first written as `DEMO4.md`, folded into DEMO3 by T1502)
- **Steps:** seed cuisines and photos for La Placita, Café Mallorca and the demo workers; add steps: owner opens "Ver detalles" on an applicant and swipes through applicants; worker opens a gig's "Ver detalles", swipes the restaurant photos and opens the menu.
- **Verify:** `setup.mjs --dry-run` lists the seeded images; read-through against the running app.

### T1705 · HAIKU · "Ver detalles" data gaps: bio, restaurant description, employee profiles
- **Depends on:** T1702
- **Files:** `packages/contracts/src/api/marketplace.ts` (`WorkerCardDto`/`WorkerSummaryDto` + `bio`, `PostingDto.restaurant` + `description`), `apps/marketplace/src/**` (profile/summary mappers, search SQL, `toPostingDto`, restaurant read model already has the description), `apps/web/src/app/(dashboard)/team/[restaurantId]/page.tsx`, a Marketplace read for "profiles of these members" (owner scope, tenant-checked)
- **Steps:** found in T1702 review: (1) restaurants never see a worker's "Sobre mí" because the worker DTOs they receive have no `bio`; add it (max 1000, already validated on save) to `WorkerSummaryDto` and `WorkerCardDto`. (2) gig sheets show no restaurant description: add `description` to `PostingDto.restaurant`. (3) Equipo shows a worker profile only when the employee had an offer with this restaurant: add a tenant-checked Marketplace route returning `WorkerSummaryDto` for the restaurant's active members (Core passes the member ids; Marketplace returns only profiles of those ids), and use it on the team page instead of `listOffers`. No phone, still.
- **Verify:** contract tests (bio/description present, length caps), marketplace route test (only requested member ids, tenant mismatch 403, no phone), team page test (employee without offers shows the profile), sheet shows bio and description.

**Done when:** owners and workers can open "Ver detalles" from any card, browse photos and the menu, see the cuisines, and move through the list without losing their place.


## M18 — Publish the whole system: production, no demo keys (2026-12-05)

Owner goal: merge `migration/main` into `main` and have every service deployable and running on real accounts, so
demos no longer depend on localhost. Two hosted environments:

- **Staging** (`staging.<domain>`, Vercel Preview + a Neon staging branch): Stripe **test** mode, real Google sign-in
  and real SMS, demo accounts allowed. Demos run here.
- **Production** (`<domain>`): real accounts only, no demo data, no test or console providers. Stripe **live** keys
  only after the G6 sign-off (`docs/go-live.md`); until then production runs with payouts off (see T1804).

The existing checklist `docs/go-live.md` stays the source for the human items; these cards do the engineering and
track the rest. Secrets are always pasted by the owner into Vercel/GitHub; Claude never handles their values.

### T1800 · OPUS · Production guards: refuse demo and test settings in production
- **Depends on:** —
- **Files:** `packages/env/src/**`, every app's env schema, `apps/web/src/app/dev/**`, `apps/*/src/lib/**` (providers), `scripts/demo/**`, `docs/env.md`
- **Steps:** when `VERCEL_ENV=production`, startup fails with a clear message if: `SMS_PROVIDER=console`, `EVENT_BUS` is the local relay, a Stripe key is `sk_test_`/`pk_test_` while `STRIPE_LIVE_MODE_ALLOWED=true` (or a live key without it, as today), Google OAuth uses a localhost redirect, `IMAGE_URL_HOSTS` contains localhost, `BLOB_READ_WRITE_TOKEN` is missing, or any `*_DEV_*`/demo flag is set (including `DEMO_BLOB_DIR`, the T1704 local image store). `/dev/*` pages and dev-only routes return 404 in production. Demo scripts already refuse non-local databases; add the same check to any script that writes data. Staging (`VERCEL_ENV=preview`) allows test keys and demo accounts.
- **Verify:** env tests per rule (production refuses, preview allows), `/dev` 404 test, `UPDATE_ENV_DOC=1` regenerates `docs/env.md` with the production rules.

### T1801 · OPUS · Image hosting for hosted environments (Blob stores)
- **Depends on:** —
- **Files:** `scripts/brand/{hero-images.mjs,upload-blob.mjs}` (new upload script), `apps/web/src/components/home/Hero.tsx`, `apps/web/next.config.*`, `packages/env/**` (`BRAND_ASSET_BASE_URL`), `docs/deploy.md`
- **Steps:**
  1. **User uploads** (photos, logos, M17 galleries/menus): one **private** Blob store per environment (staging, production), never the local/demo store. Document creating them and setting `BLOB_READ_WRITE_TOKEN` and `IMAGE_URL_HOSTS` on web and marketplace.
  2. **Brand images** (owner decision 2026-12-05: served from Blob): a **public** Blob store for brand art. `upload-blob.mjs` uploads the generated hero set (and any future landing art from `future design/`, only images the app uses; mockups stay out) under stable, content-hashed names, idempotent, and prints the base URL. The hero reads `BRAND_ASSET_BASE_URL` (falls back to `/brand` locally), adds `<link rel="preconnect">` to the Blob host and keeps the preload, so the extra origin costs as little as possible.
  3. The landing page stays statically prerendered (○ in `next build`); a check in CI fails if `/` becomes dynamic.
- **Verify:** upload script dry-run lists files and hashes; hero test (env base URL vs local fallback, preconnect present); build check for static `/`; a Lighthouse run on staging recorded in `docs/deploy.md`.

### T1802 · HAIKU · Clean data: no demo data in staging-only paths or production
- **Depends on:** —
- **Files:** `scripts/demo/**`, `apps/*/prisma/migrations/**` (reference data only), `scripts/prod/bootstrap.mjs` (new), `apps/web/public/demo/**`
- **Steps:** production gets only reference data from migrations (nav links, position catalog). Demo accounts, faces and seeds stay demo/staging-only: `public/demo/*` moves to a path served only outside production (or to the staging Blob store). `scripts/prod/bootstrap.mjs` creates the first platform admin from the owner's own sign-in (no hardcoded identity) and runs the pending "production owner backfill" item. Refuses to run against anything but the URL passed explicitly, with a dry run by default.
- **Verify:** production build has no `/demo` assets; bootstrap dry-run output; demo scripts still refuse non-local URLs.

### T1803 · OPUS · Provision staging and production (with the owner)
- **Depends on:** T1800 (guards catch mistakes while provisioning)
- **Files:** `docs/deploy.md`, `docs/go-live.md` §4, `packages/deploy-config/**`, `scripts/prod/check.mjs` (new), `.github/workflows/release.yml`
- **Steps:** work through `docs/go-live.md` §4 together, staging first, then production:
  - **Claude (with approval per step, via Vercel/Neon/GitHub tooling, no secret values):** six Vercel projects and domains, env var *names* per `docs/env.md` checked present, Neon branches with service roles **only via `infra/sql`**, GitHub Environments `staging`/`production` with `MIGRATE_URL_<APP>` placeholders, QStash topics/URLs, cron schedules, WAF rules, webhook URLs listed for Stripe.
  - **Owner:** paste every secret (Google OAuth client per domain, Twilio Verify + Messaging, VAPID, QStash keys, Stripe keys and webhook secrets, Blob tokens, service-auth keys), domain DNS, Twilio sender registration.
  - `scripts/prod/check.mjs <env>`: calls each service's health route, checks service-to-service auth, event delivery (QStash round trip), Blob read/write, and lists missing env names. No secrets printed.
- **Verify:** `check.mjs staging` and `check.mjs production` all green; recorded in `docs/deploy.md`.

### T1804 · OPUS · Human gates and launch switches (tracked, not coded)
- **Depends on:** —
- **Files:** `docs/go-live.md`
- **Steps:** owner items, each checked off with a date: G1 credential rotation (Google secret, old Stripe keys, Mobiscroll token, history purge decision); G4 Terms/Privacy approval; G5 worker classification counsel; **G6 payouts counsel + Stripe live activation** (Connect Express, business profile, public business name); Twilio A2P/toll-free registration; support email, status page. Until G6, production runs with `STRIPE_LIVE_MODE_ALLOWED=false` and payouts/charges disabled behind a flag ("Pagos llegan pronto"), so it carries no test keys. Launch switches per §6.
- **Verify:** `docs/go-live.md` fully checked with dates; Claude reports what is still open before T1805.

### T1805 · OPUS · Merge to main and release
- **Depends on:** T1800–T1803; T1804 for the payment switches
- **Files:** —, `.github/workflows/release.yml`, `docs/deploy.md`
- **Steps:** open the PR `migration/main` → `main` (owner merges). CI green incl. Appendix E and every `next build`. Release workflow runs migrations on staging, then the staging deploy; **live runs on staging** (`docs/go-live.md` §5: Google sign-in, real SMS, push, Stripe test end to end, E22/E23, gate M6 walk-through) and a DEMO run on staging. Then production: migrations, deploy, `check.mjs production`, smoke test with the owner's own accounts, rollback plan written (previous deployment promote + migrations are backward compatible).
- **Verify:** staging live runs recorded; production smoke test recorded; `main` = released commit.

### T1806 · OPUS · CLAUDE.md per project
- **Depends on:** — (best done well before T1803: the guides help during provisioning and deployment)
- **Files:** `CLAUDE.md` (root: new "Project guides" map), new `CLAUDE.md` in each of: `apps/web`, `apps/workforce`, `apps/calendar`, `apps/marketplace`, `apps/payments`, `apps/notifications`; `packages/contracts`, `packages/deploy-config`, `packages/env`, `packages/events`, `packages/matching`, `packages/observability`, `packages/pricing`, `packages/scheduler-ui`, `packages/service-auth`, `packages/smoke`, `packages/ui`; `packages/config/eslint`, `packages/config/tsconfig`, `packages/config/vitest` (three separate packages; `packages/config` itself has no package.json and gets no file); `infra`; `scripts` (covers `brand/`, `demo/`, `plan-to-github-project.ps1`, and `prod/` once T1802/T1803 add it); `tests/acceptance/src/claude_guides.test.ts` (new guard)
- **Steps:** owner request (2026-12-05): every project under apps, packages, infra and scripts gets a CLAUDE.md, and the root CLAUDE.md maps to them.
  1. **Sections per file** (omit a section that does not apply, never pad):
     - **Purpose**: what the project is, which service owns it (e.g. web = Core), who calls it and whom it calls.
     - **Run, test, build**: its exact `pnpm --filter …` commands (dev port, `test`, `typecheck`, `next build` + restoring `next-env.d.ts`, `db:migrate:dev`), and which `*_TEST_DATABASE_URL` its DB tests need.
     - **Env**: the variables it reads through `@mesero/env` (`getEnv('<service>')`), names only, linking `docs/env.md` for the full table; flags that change behavior (`PLATFORM_FEE_ENABLED`, `SMS_PROVIDER`, …).
     - **Database** (apps and infra): its schema and role, where `prisma/schema.prisma` and migrations live, the migrate-diff check, and that migrations run only in the release workflow and stay backward compatible.
     - **Interfaces**: the routes it serves (scopes), the events it produces and consumes (by name, pointing at `packages/contracts/src/events.ts`), and the contracts it uses; for packages, the public exports and who imports them.
     - **Rules and gotchas specific to it**: e.g. web: `revealPhone` is the only phone path, every Server Action re-checks membership; services: compare `tenantId` with `restaurantId`, `consumeOnce` for idempotency, outbox in the same transaction; payments: integer cents, double-entry ledger, Stripe test mode; notifications: the only consumer of `core.user.phone_verified`, never log a phone; infra: roles only via `infra/sql`; scripts: demo scripts refuse non-local databases, no destructive SQL on shared databases; deploy-config: `vercel.ts` relative `.ts` import.
     - **Docs**: links to its README, `docs/architecture.md`, `docs/payments.md`, `docs/deploy.md`, `docs/security-review.md` as relevant.
  2. **Length target**: about 40–80 lines per app, 15–40 per package, infra and scripts; the config packages and `packages/smoke` can be a few lines. Point to READMEs and docs instead of copying them, so the files stay cheap as agent context.
  3. **No duplication**: global rules (phone privacy, secrets, DB roles, Stripe live keys, migrations, git) stay in the root file; per-project files hold only what is specific to that project and refer to the root rule by name where needed.
  4. **No secrets, ever**: env var names only, no values, connection strings, keys, tokens, real phone numbers or account identifiers beyond what the root file already has. The E25 scan covers the new files.
  5. **Root map**: the root `CLAUDE.md` gains a "## Project guides" section listing every per-project CLAUDE.md as a relative link with a one-line description (and `packages/smoke`, which the Layout section misses today).
  6. **AGENTS.md**: apps that have one get CLAUDE.md alongside it. `apps/web/AGENTS.md` (tracked, maintained by `next dev`) is referenced from `apps/web/CLAUDE.md`, not copied. The other apps' AGENTS.md files are untracked and kept by the owner: do not delete, modify or commit them; their CLAUDE.md says "read AGENTS.md if present" instead of importing it.
  7. Write each file from the code as it is (routes, events, env schema), not from memory of the plan.
- **Verify:** `tests/acceptance/src/claude_guides.test.ts` fails if any project (each `apps/*` and `packages/*` and `packages/config/*` directory with a package.json, plus `infra` and `scripts`) lacks a CLAUDE.md, if the root "Project guides" map misses one or links a file that does not exist; E25 green; a read-through of every file against its project (commands run as written, names match the code, nothing duplicated from the root).

**Done when:** `main` is deployed to staging and production on real accounts, demos run on staging, production
has no demo data, test keys or console providers, and every project under apps, packages, infra and scripts has a
CLAUDE.md guide mapped from the root CLAUDE.md.

---

# APPENDICES

### M18 · UI polish: brand flair and motion (owner request 2026-12-06)

Owner request: carry the homepage's artistic flair (the arched corners of the hero frame and the `HibiscusTile`) into
the app, and modernize the CSS with transitions as people move through the UI. Rules for every card below: motion only
under `prefers-reduced-motion: no-preference` (static otherwise, never hiding content); ornaments are `aria-hidden`,
never focusable and never cover a control, the carousel dots or text; no layout shift (CLS) from an animation; brand
tokens only (no new colours); read `apps/web/node_modules/next/dist/docs/` before touching framework code
(`app/guides/view-transitions.md`). These cards do not block T1803–T1805. Owner decision (2026-12-06): build them now, before the DEMO3 recording; T1800–T1806 still wait for the recording.

### T1807 · HAIKU · Brand ornaments as shared components
- **Depends on:** —
- **Files:** `apps/web/src/components/brand/**` (new), `apps/web/src/components/home/Ornaments.tsx`, `apps/web/src/components/home/Hero.tsx`, `docs/design.md` (or the existing design notes)
- **Steps:** (1) move `HibiscusTile` (and `TileField`) to `components/brand/` and re-export from `home/Ornaments` so the hero is unchanged; add a `size` prop and a `tone` for dark backgrounds (the sidebar is `bg-ink`). (2) Add `ArchFrame`: the hero's clipping frame as a component, with the hero's shape: `rounded-panel` (16 px) on every corner plus one large top-left arch; arch size `sm | md | lg`, `overflow-clip` like the hero. Owner decision (2026-12-06): no bottom-right arch; the other corners stay the normal 16 px. (3) Document when to use each (photos and hero art only; not on forms, tables or dialogs themselves).
- **Verify:** hero screenshot identical before/after; component tests (arch sizes render the right classes, ornament is aria-hidden and not focusable).

### T1808 · HAIKU · Flair on the "Ver detalles" photos
- **Depends on:** T1807
- **Files:** `apps/web/src/components/common/PhotoCarousel.tsx`, `apps/web/src/components/common/ProfileSheet.tsx` (and the details sheet that hosts it), their tests, `apps/web/tests/e2e/screenshots.spec.ts`
- **Steps:** owner decision (2026-12-06): the flair goes on the **photo carousel** only, not on the sheet itself (the sheet is full screen on mobile, so its corners don't show, and it scrolls and holds the buttons). (1) Wrap the carousel in `ArchFrame` (top-left arch only, the other corners the normal 16 px; arch `md` on desktop, `sm` on mobile). (2) A `HibiscusTile` overlaps the frame's bottom-left corner like the hero (≈56 px mobile, 72 px desktop), `pointer-events-none`, clear of the arrows and the dots. (3) The initials fallback (no photos) and a profile without a gig profile use the same frame, so every card looks alike. (4) Same treatment on the worker side (gig → restaurant photos) and the owner side (applicant / team / Buscar personal → worker photos), and on `/r/<slug>` photos.
- **Verify:** component tests (frame present with and without photos; tile aria-hidden; arrows and dots still clickable — hit-test in the e2e); screenshots at 390 and 1280 px for a gig and a worker; a11y spec still green.

### T1809 · HAIKU · HibiscusTile beside the MeseroPR wordmark in the app
- **Depends on:** T1807
- **Files:** `apps/web/src/components/Header/Wordmark.tsx`, `apps/web/src/components/Layout/AppShell.tsx`, tests
- **Steps:** owner request: next to the "MeseroPR" title on `/me`, show the `HibiscusTile`. `/me` uses the signed-in `AppShell`, so add it there: the desktop sidebar (dark, `tone="inverse"`) and the mobile top bar, so every signed-in page matches (`/me`, Horario, Equipo, …). Add an optional `mark` prop to `Wordmark` (default off, so the public header and login stay as they are unless the owner asks); the tile is ~28 px tall, aligned to the text baseline, aria-hidden, and part of the same home link (the link's accessible name stays "MeseroPR"). Mobile top bar height must not grow.
- **Verify:** Wordmark tests (mark on/off, accessible name unchanged); screenshots of the sidebar and the mobile bar.

### T1810 · HAIKU · Motion foundation: tokens and reduced-motion rules
- **Depends on:** —
- **Files:** `apps/web/src/app/globals.css`, `apps/web/tailwind.config.ts`, `packages/ui/**` (if shared tokens live there), `docs/design.md`
- **Steps:** (1) Motion tokens as CSS variables + Tailwind theme: durations (`fast` 120 ms, `base` 200 ms, `slow` 320 ms) and easings (standard, emphasized-in, emphasized-out). (2) One global reduced-motion rule (transitions and animations off or cut to opacity). (3) Utilities: `animate-fade-in`, `animate-slide-up`, `animate-scale-in`, and transition presets for colour/shadow/transform. (4) Replace ad-hoc `transition`/durations in components with the tokens (grep and convert).
- **Verify:** unit test that the reduced-motion rule exists and covers the utilities; lint/typecheck; no visual change except timings (screenshots).

### T1811 · OPUS · Page transitions with View Transitions
- **Depends on:** T1810
- **Files:** `apps/web/next.config.*`, `apps/web/src/app/**/layout.tsx`, `apps/web/src/components/Layout/AppShell.tsx`, `apps/web/src/components/common/ProfileSheet.tsx`, e2e
- **Steps:** follow `node_modules/next/dist/docs/app/guides/view-transitions.md` for this Next version. (1) Cross-fade/slide the main content between signed-in pages (sidebar and top bar stay still: give them their own view-transition names). (2) The "Ver detalles" sheet: open/close animation (scale+fade on desktop, slide-up on mobile), and Anterior/Siguiente or a card swipe slides the card in the swipe direction (shared names so the photo morphs, if supported). (3) Browser back/forward keep working, focus management unchanged (focus trap, Esc returns focus), `?detalle=` deep links still open without animation. (4) Fallback where View Transitions aren't supported: instant, no errors.
- **Verify:** e2e: navigate between pages and through the sheet with transitions on and with reduced motion (no animation, same end state); a11y spec green; no console errors; Lighthouse/INP not worse (note numbers before/after).

### T1812 · HAIKU · Micro-interactions and loading states
- **Depends on:** T1810
- **Files:** `apps/web/src/components/ui/**` (Button, Card, inputs, Dialog, toasts), `apps/web/src/components/Layout/**` (nav), `apps/web/src/app/**/loading.tsx` (new where pages fetch)
- **Steps:** (1) Buttons: hover/active press (subtle scale or shadow), disabled without motion. (2) Cards on the gig board, Equipo, Buscar personal: hover lift (shadow + 1–2 px), focus-visible ring consistent. (3) Nav: animated active indicator in the sidebar and `/me` tabs. (4) Skeletons (`loading.tsx`) for the gig board, Horario, Equipo, Solicitudes and /me pages, matching the final layout (no CLS). (5) Toasts/status messages fade in/out; form errors slide in.
- **Verify:** component tests for states; screenshots; a11y spec; CLS 0 on the skeleton → content swap (e2e measures layout shift).

### T1813 · HAIKU · Scheduler motion
- **Depends on:** T1810
- **Files:** `packages/scheduler-ui/**`, `apps/web/src/components/schedule/**`, Playwright scheduler suite
- **Steps:** (1) Week change slides in the direction of travel. (2) A shift card animates to its new slot after a drag/drop or edit, and new shifts fade in (draft vs published styles unchanged). (3) Conflict and availability cues fade in instead of popping. (4) Nothing animates during a drag (performance); reduced motion → instant.
- **Verify:** `pnpm --filter @mesero/web test:e2e` scheduler suite green on desktop, tablet-touch and mobile; frame-time check while dragging with 40+ shifts.

### T1814 · HAIKU · Visual QA of the polish
- **Depends on:** T1808, T1809, T1811, T1812, T1813
- **Files:** `apps/web/tests/e2e/screenshots.spec.ts`, `apps/web/tests/e2e/a11y.spec.ts`, `docs/design.md`
- **Steps:** screenshot set for owner review (home, gigs + sheet, Equipo + sheet, /me, Horario at 390/768/1280, light only), a reduced-motion pass, keyboard-only pass through the sheet, and a short "motion and ornaments" section in the design doc with do/don't examples.
- **Verify:** owner reviews the screenshots; a11y spec green.

### M18 · DEMO3 fixes (found while recording DEMO3, 2026-12-08)

The feature freeze applies: these are fixes, except T1822 (marked). Only problems that affect the app for real users
are here; demo-only problems (seed data, demo scripts, local logs, `localhost` calendar feeds, the OTP rate limit
hitting one machine with many test accounts) are not cards. Already fixed during the recording: §2 B4, moving a shift
from one person to another (Sugeridos "Asignar", the editor's Empleado) failed with 409 because workforce assigns only
an empty shift; `moveShift` now unassigns first (commit 811fc8f). T1800–T1806 still wait for the DEMO3 recording.

### T1815 · OPUS · Horario: dragging a shift to another row does nothing
- **Depends on:** —
- **Files:** `packages/scheduler-ui/**`, `apps/web/src/components/schedule/board/**`, `apps/web/src/components/schedule/adapter.ts` (`moveToPatch`), Playwright scheduler suite
- **Steps:** owner report (DEMO3 §2 B, E4): neither the owner (mouse) nor the agent could drag a shift onto another person's row, in Semana or Vista por horas; nothing happens and no request is sent. Moving within a row and stretching the end do work. (1) Reproduce by hand and in the e2e suite (desktop mouse, tablet touch). (2) Check the drag activation (distance/delay), the row drop targets and whether the M18 scheduler motion (T1813, "nothing animates during a drag") or the T1811 view transitions broke hit-testing. (3) A drop onto a person runs the reassign path in `moveShift` (unassign then assign, commit 811fc8f); onto Sin asignar, an unassign; onto a gig row, the "Las personas de gigs solo trabajan el turno que aceptaron…" message.
- **Verify:** e2e: drag open → person, person → person, person → Sin asignar, anything → gig row (message), in both views, mouse and touch; `pnpm --filter @mesero/web test:e2e` green.

### T1816 · HAIKU · Gigs board: Aplicar applies from the card and the sheet, and shows "busy"
- **Depends on:** —
- **Files:** `apps/web/src/app/(public)/gigs/page.tsx`, `apps/web/src/components/gigs/GigCard.tsx`, `apps/web/src/components/gigs/details.tsx`, `apps/web/src/components/offers/ApplyButton.tsx`, tests
- **Steps:** (1) DEMO3 §3 C2: "Aplicar" on a board card is a link to `/gigs/<id>`, where the worker has to press Aplicar again. Make it the same apply action as on the gig page (signed out: it still goes to sign-in and back). (2) DEMO3 §2 H5: "Ya tienes un turno a esa hora." and the disabled Aplicar show only on `/gigs/<id>`; the card and the "Ver detalles" sheet (`?detalle=`) still offer Aplicar (the server rejects it). Compute `busy` once per board load for the signed-in worker (same source as `/gigs/[id]`) and pass it to the apply button on the card and in the sheet. The message names no restaurant or place.
- **Verify:** component tests (card Aplicar submits and shows "Solicitud enviada."; busy → disabled + message on card and sheet; signed out → sign-in); page test for the board with an overlapping gig.

### T1817 · HAIKU · Publicar como gig: rate prefilled, success message after publishing
- **Depends on:** —
- **Files:** `apps/web/src/app/(dashboard)/offers/[restaurantId]/page.tsx` and its publish-shift form/action, tests
- **Steps:** DEMO3 §2 H3: (1) the Tarifa por hora field is empty ("15.00" is only a placeholder), so the first click fails with the browser's English "Please fill out this field": prefill the position's suggested rate when there is one, otherwise show a Spanish required message. (2) After a successful publish the page reloads with `?shift=` still set and shows "Este turno ya no está abierto… ya está publicado." Redirect without `shift` and show "Publicado como gig. Las solicitudes y la cancelación están en Ofertas."
- **Verify:** action/page tests: prefilled value; Spanish validation; after publish, no `shift` param and the success message, never the "ya no está abierto" warning.

### T1818 · HAIKU · Copy fixes from DEMO3
- **Depends on:** —
- **Files:** `packages/ui/src/i18n/es-PR.ts`, `apps/web/src/components/schedule/gaps/GapsView.tsx`, the Solicitudes del personal page (`/schedule/<id>/requests`), `/applications` page, `/offers/<id>` Solicitudes list, tests
- **Steps:** (1) Solicitudes del personal: Aprobar/Rechazar show "Aprobada." / "Rechazada." (status message), not just a disappearing row (§2 H1). (2) Turnos abiertos shows the raw role code: "Ayudante de mesa (BUSSER)" → "Ayudante de mesa" (§2 H2). (3) Day headings: "Sábado, 12 De Diciembre" → "Sábado, 12 de diciembre" (§2 H2). (4) Mis solicitudes: an accepted request still shows "Vence jueves, 10 de diciembre"; show the expiry only while the request is pending (§2 H9). (5) When the owner accepts one applicant, the other applications to the same gig show "Vencida" (§3 C5); show "No seleccionada" (owner and worker side) for applications closed because someone else was chosen, and keep "Vencida" for real expiry.
- **Verify:** component tests for each string; a test that a closed-by-acceptance application renders "No seleccionada".

### T1819 · HAIKU · Confirmar horas without a card on file
- **Depends on:** —
- **Files:** `apps/web/src/app/(dashboard)/payments/[restaurantId]/page.tsx` and its confirm action, tests
- **Steps:** DEMO3 §2 I2: with no card saved, Confirmar horas charges, fails, and shows "El cargo falló… No podrás publicar turnos hasta resolverlo." (adding a card retried it and it showed Pagado). Before confirming, if there is no card, say so next to the button and link to Método de pago (confirming stays allowed; the charge retries when a card is added).
- **Verify:** page test (no card → warning + link; card → no warning).

### T1820 · HAIKU · Sidebar "Cubrir turnos" opens the suggestions page
- **Depends on:** —
- **Files:** `apps/web/src/components/Layout/nav-groups.ts` (and wherever the owner nav builds the `fillGaps` link), `apps/web/src/components/schedule/gaps/GapsView.tsx`, tests
- **Steps:** DEMO3 §2 H4, §3 F3: the sidebar's "Cubrir turnos" opens the schedule's Turnos abiertos (`/schedule/<id>/gaps`), a plain list with no way to find someone; the page that suggests people and publishes gigs is `/fill-gaps/<id>`, which no menu reaches. Point "Cubrir turnos" at `/fill-gaps/<id>`; on Turnos abiertos add a link per open shift (or one for the page) to Cubrir turnos. Keep the current-link rule (longest matching href) correct for both pages.
- **Verify:** nav test (href is `/fill-gaps/<id>`, marked current there); GapsView test for the new link.

### T1821 · HAIKU · Offers say what the job is (card and SMS)
- **Depends on:** —
- **Files:** `packages/contracts/src/events.ts` (`Offer` payload, additive optional fields), `apps/marketplace` offer creation (enqueue), `apps/notifications/src/domain/templates.ts`, `apps/web/src/components/offers/OfferCards.tsx` and the `/applications` page, tests
- **Steps:** DEMO3 (Héctor, 2026-12-08): the worker's "Ofertas para ti" card shows only "Oferta de turno", the rate, tips and the expiry; the SMS (stored in `notifications.delivery`) says "Un restaurante te ofrece un turno a $18.00/h. Responde antes de que venza." Neither names the restaurant, the position or the shift's day and time, so the worker must accept blind. (1) Card: restaurant name (link to `/r/<slug>`), position label (`POSITION_LABELS`), date and time in Puerto Rico time, estimated pay, then Aceptar/Rechazar. (2) Event: add optional `restaurantName`, `positionCode`, `startAt`, `endAt` to the `Offer` payload (backward compatible; old events still render the generic text). (3) SMS/push: "La Placita te ofrece un turno de Cocinero/a el sáb 12 dic, 6–10 p. m., a $18.00/h. Responde antes de que venza." No phone, no address.
- **Verify:** contracts test (old payload still parses); template tests (full and fallback text, length); OfferCards test; marketplace test that the outbox payload carries the new fields.

### T1822 · OPUS · In-app notifications list (feature: waits for the freeze to lift)
- **Depends on:** —
- **Files:** `apps/notifications` (new `GET /api/v1/deliveries/me`, keyset-paginated, own rows only), `packages/contracts`, `apps/web/src/app/(dashboard)/me/notifications/page.tsx` (or a bell in the shell), tests
- **Steps:** DEMO3: "Notificaciones" holds only settings; a worker or owner cannot see a past alert again (the offer text, "Tienes un turno nuevo", a schedule conflict). The rendered title, body and url are already stored per delivery (`notifications.delivery`). Show the user's recent notifications (one entry per event, not per channel), newest first, each linking to its `url`, with unread marking. Never show phones; `body` already has none.
- **Verify:** route tests (only own rows, tenant-free user scope, pagination); page test; no phone digits in the DTO.

## A — Contract conventions
IDs `uuid` (third-party ids `string`); money integer cents; rates integer cents/hour; time ISO-8601 UTC; phone `E164` appears **only** in `ContactRevealDto` and the sign-in flow; every response schema is parsed with `parseOut` (strict); error shape and codes in `docs/plan/api.md`.

## B — Event catalog
Envelope: `{ id, type, schemaVersion, occurredAt, tenantId?, aggregateId, aggregateVersion, data }`. "notify" = Notifications consumes it.

| Event | Producer | Key data | Consumers |
|---|---|---|---|
| `core.restaurant.updated` | Core | public fields incl. `tipPolicy`, `tipNote`, `isListed` | Marketplace, Calendar (name only, for the worker feed) |
| `core.membership.activated` / `.ended` | Core | membershipId, userId, restaurantId, engagement, displayName | Workforce, notify |
| `core.contact_grant.created` / `.revoked` | Core | grantId, restaurantId, workerUserId, reason | — (audit) |
| `core.user.phone_verified` | Core | userId, phoneE164 | **Notifications only** |
| `workforce.shift.published` / `.assigned` / `.changed` / `.cancelled` | Workforce | shiftId, restaurantId, staffId?, userId?, start/end, positionId, version | Calendar, Marketplace, notify |
| `calendar.availability.updated` | Calendar | userId, sharedWith[], windows[], ownWindows[]? (T1400: worker-only view) | Marketplace |
| `calendar.occupancy.reserved` / `.released` / `.conflict` | Calendar | userId, range, reservationId | Workforce, notify (conflict) |
| `marketplace.posting.created` / `.filled` / `.cancelled` | Marketplace | postingId, restaurantId, rate, tipPolicy | notify (matching workers) |
| `marketplace.offer.created` / `.accepted` / `.declined` / `.expired` | Marketplace | offerId, postingId, restaurantId, workerUserId, hourlyRateCents | notify |
| `marketplace.match.created` / `.confirmed` / `.failed` / `.completed` | Marketplace | matchId, shiftId?, reason? | Core (grant), Payments (completed), notify |
| `marketplace.rating.created` | Marketplace | matchId, stars | — |
| `marketplace.profile.updated` | Marketplace | userId, hasProfile, discoverable? (no personal data) | Core (`worker_profile_ref`, T1208) |
| `payments.charge.succeeded` / `.failed`, `payments.payout.created` | Payments | matchId, cents | Marketplace, notify |

## C — Endpoints
See `docs/plan/api.md` (authoritative).

## D — State machines
- **Membership:** `INVITED→PENDING→ACTIVE→ENDED`; `ENDED→ACTIVE` (rehire); `PENDING→REJECTED`; `INVITED→EXPIRED`. Only the restaurant OWNER moves `PENDING→ACTIVE|REJECTED` and `ACTIVE→ENDED`; only the user moves `INVITED→PENDING`.
- **Offer:** `OFFERED` (restaurant → worker) or `APPLIED` (worker → posting). `OFFERED → ACCEPTED_BY_WORKER` (worker); `APPLIED → ACCEPTED_BY_RESTAURANT` (owner/manager). Either → `DECLINED` by the other party, or → `EXPIRED` by the system after `OFFER_TTL_HOURS`. An accepted offer creates a `Match` in `RESERVING`.
- **Match:** `RESERVING → CONFIRMED` (Workforce assign succeeded) | `FAILED` (conflict). `CONFIRMED → COMPLETED` (restaurant marks worked) → `PAID` (Payments); `CONFIRMED → CANCELLED` (either side before start; consequences documented in T609).
- **Shift:** `DRAFT→PUBLISHED→ASSIGNED→COMPLETED`; `→CANCELLED` from any non-completed state; open shift = `staffId null`.
- **Reservation:** `RESERVED → SHIFT` (commit) | expired/released.
- **Payment:** `PENDING → SUCCEEDED | FAILED | REQUIRES_ACTION`; `SUCCEEDED → REFUNDED`.

## E — Acceptance matrix (each row becomes a test named `E<n>_…`)
| ID | Scenario | Expected |
|---|---|---|
| E1 | Owner requests phone of an ACTIVE hire with a live grant | returned; one `ContactAccessLog` row |
| E2 | …of a PENDING/INVITED/REJECTED person | not returned |
| E3 | …after the membership ENDED / grant revoked or expired | not returned |
| E4 | A MANAGER or STAFF member requests any phone | not returned |
| E5 | Owner of restaurant A requests a worker hired only by B | not returned |
| E6 | Any non-contact DTO, search result, event payload, log line | no phone field |
| E7 | 50 sign-in codes for one number / one IP | rate-limited; sends capped |
| E8 | Fire an employee, reuse their old session | privileged calls denied on the next request |
| E9 | Two managers assign overlapping shifts to one person | one 201, one 409 `SHIFT_OVERLAP` |
| E10 | Two restaurants book the same worker at overlapping times | one succeeds, one 409 `OCCUPIED`; no details leaked |
| E11 | Worker uploads an ICS covering a time; a restaurant books it | 409 `OCCUPIED` |
| E12 | Duplicate / out-of-order workforce event | Calendar state unchanged / not regressed |
| E13 | Duplicate Stripe webhook; out-of-order subscription update | no duplicate change; no regression |
| E14 | Subscription cancelled (flag on) | owner stays owner; premium features gated; members remain |
| E15 | Offer accepted by one side only | no assignment, grant or charge |
| E16 | Both sides accept | shift assigned, grant created, exactly one `match.confirmed` |
| E17 | Two workers accept the same gap at once | one CONFIRMED, one FAILED |
| E18 | Search for a worker who did not share availability with the asker | worker shown without availability |
| E19 | Blocked worker/restaurant | excluded from search and recommendations both ways |
| E20 | Recommendations | never violate hard filters (incl. rate ≥ worker minimum); on the worker side (T1306) preference misses are kept and flagged, only blocked/busy/rest gap hide; every item has reasons |
| E21 | Calendar or Notifications down | Workforce still publishes/assigns; events delivered later, once |
| E22 | Kill an instance mid-request | no committed data lost |
| E23 | Same authenticated request on another instance | same result |
| E24 | Test-mode cycle: rate × hours → charge → payout | ledger balances; duplicate webhook ignored; failed charge flagged |
| E25 | Secrets scan | no keys/tokens; `session.json` and the Mobiscroll token not tracked |
| E26 | `PLATFORM_FEE_ENABLED=false` | fee 0 in API and UI; no fee line; the worker receives exactly rate × hours |
| E27 | `PLATFORM_FEE_ENABLED=true`, bps 1000 | restaurant charged pay + 10%; the worker receives pay |
| E28 | `SUBSCRIPTION_REQUIRED=false` | no billing UI, no seat limit |
| E29 | Public gig board | shows hourly rate and tip policy; no address/phone/staff; works signed-out |
| E30 | Posting below `MIN_HOURLY_RATE_CENTS` | 422 `RATE_BELOW_MINIMUM` |
| E31 | Restaurant changes its tip policy | new postings snapshot it; existing offers keep the frozen value |
| E32 | Scheduler | acceptance list 1–12 in `docs/plan/scheduler.md` |
| E33 | New restaurant | owner adds positions on the positions screen, then creates a shift (T1002) |
| E34 | Owner reviews an applicant | name, rating, positions and photo shown; never the phone (T1101) |
| E35 | Owner uploads a logo | signed-in workers see it on the gig board; signed-out visitors see initials (T1104); photos of the place and the menu follow the logo, worker gallery photos follow the main photo (T1701) |
| E36 | Owner turns on Pago automático for a worker | their completed shift is charged and paid without confirming hours (T1105) |
| E37 | An automatic charge fails | the restaurant's owner is notified with a link to Pagos (T1106) |
| E38 | Owner plans the week in the team-by-day view | creates and edits a shift with the keyboard; status is readable without color (T1203) |
| E39 | Visitor opens the homepage with reduced motion or without JavaScript | every section, link and CTA is present and readable (T1205) |
| E40 | Owner and employee open the app | each sees only the sidebar links for their type, read from nav_link; restaurant links point only to restaurants they belong to (T1206) |
| E41 | Owner or worker opens "Ver detalles" on a card | a sheet with the photos (swipe, arrows, dots, ←/→, "Foto 2 de 3"), cuisines and, for a restaurant, the tip policy and the menu; Anterior / Siguiente and a swipe move through the same list, `?detalle=<id>` reopens it, Esc returns focus; a swipe never decides, only the existing buttons do; signed-out visitors get no upload URLs (T1702) |
| E42 | Owner saves the restaurant's address or pin | its staff and a gig worker with a live booking (from booking until 24 h after the shift) see "Cómo llegar" with "Abrir en mapas"; anyone else, the gig board, public pages, events and DTOs see only the municipio (T1500) |
| E43 | Owner posts an open schedule shift as a gig ("Publicar como gig") | the posting uses that same shift (no second shift); booking fills it, cancelling the posting puts it back as an open schedule shift; another restaurant's shift is refused (T1505) |

## F — Orchestrator checklist per merged task
1. Diff read; files within the card list. 2. Verify commands run by **you**, green. 3. No secrets, no unapproved dependency, no logging of user data. 4. `MIGRATION_STATE.md` updated; worktree and Neon branch deleted.

## G — Known risks and open items
- **SMS pumping/fraud** on the send-code route (rate limits, `+1` only, BotID, spend cap, volume alarm).
- **Platform absorbs Stripe fees** while the platform fee is off (≈ 2.9% + 30¢ per charge plus Connect costs): model the monthly cost before launch; the fee flag exists to fix it later.
- **Worker classification and tipped-wage law** (G5) can change the product; keep pay/tips logic behind the flags and policy fields.
- **Single Neon region** (us-east-2); Vercel functions pinned to `iad1`. Latency for Puerto Rico users is fine for this workload.
- **Neon history retention is 1 day**; raise it before real data exists.
- **Tracked secrets:** `.npmrc` (Mobiscroll token) and `session.json` are in git history; the purge decision is G1.
- **Vercel Queues vs QStash:** both are at-least-once; the `EventBus` interface lets us swap. Re-evaluate at T105.
