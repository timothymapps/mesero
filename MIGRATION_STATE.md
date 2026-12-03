# MIGRATION_STATE.md

Resume file for the orchestrator. Plan: `MIGRATION_PLAN.md`. GitHub Project: https://github.com/users/timothymapps/projects/1

## Environment (2026-12-03)
| Item | Value |
|---|---|
| Node | v22.18.0 |
| pnpm | 9.9.0 (legacy repo pinned 8.5.1 in CI; T100 pins the new version) |
| corepack | 0.33.0 |
| Vercel CLI | 31.0.1 (outdated; upgrade recommended) |
| gh | 2.106.0, scopes include `repo`, `project` |
| Neon project | `soft-bar-66177962`, `aws-us-east-2`, Postgres 18 |
| Neon `production` | `br-super-bar-beraqq6j` (default, empty; do not develop here) |
| Neon `dev` | `br-steep-frost-be950c7j` (created 2026-12-03 from production) |
| Extensions on `dev` | btree_gist 1.8, pg_trgm 1.6, pgcrypto 1.4 |
| Git | integration branch `migration/main` (local only, not pushed) |
| Turborepo | 2.11.13 |

## Tasks
| id | status | branch | executor | notes |
|---|---|---|---|---|
| T000 | done | - | HUMAN/OPUS | tools installed; G1 deferred to end |
| T001 | done | migration/main | OPUS | baseline not run: legacy `pnpm install` is expected to fail now that the Mobiscroll registry token was removed from `.npmrc` |
| T002 | done | migration/main | OPUS (did it directly) | tsc OK, `next build --no-lint` OK; lint has legacy CRLF/prettier errors |
| T003 | done | dev | OPUS | dev branch + extensions + overlap smoke test PASSED; roles/schemas applied via T104 |
| T104 | done | migration/main | OPUS | infra/sql applied to `dev`: 6 schemas owned by svc_* roles (NOLOGIN until 02_role_passwords.sql); verified cross-schema read denied + public create blocked. Roles created in SQL, not Neon API (API roles join neon_superuser) |
| T101 | done | merged ce933e0 | HAIKU + OPUS | @mesero/tsconfig, @mesero/eslint-config (ESLint 9 flat, eslint peer), @mesero/vitest-config (vitest 5.1.2 peer), @mesero/smoke. Note: run `prisma generate` for apps/web after any install (client goes stale) |
| T103 | done | merged 40c50ae | OPUS | @mesero/service-auth, jose 6.2.19; ES256 + typ service+jwt, ttl<=120s; 24 tests (alg none, HS256 confusion, prototype issuers, ttl) |
| T106 | done | merged 9f68a72 | HAIKU | .github/workflows/ci.yml (web lint excluded until T290/T902), .gitattributes eol=lf (no renormalize yet) |
| T109 | done | merged 8550607 | HAIKU | @mesero/observability, pino 10.4.0, redaction 4 levels |
| T105 | done | merged | OPUS | @mesero/events: outbox (seq-ordered, advisory-locked drain), QStash + in-memory bus, consumeOnce (dup + stale), drain/ingest routes; 21 tests incl. real-Postgres concurrency. DB tests: EVENTS_TEST_DATABASE_URL (turbo env + CI); local runs use a throwaway PG16 cluster (`initdb` in the scratchpad, port 54329, trust auth) |
| T102 | done | merged | OPUS | @mesero/contracts: 22 enums (parity-tested vs schemas.md), DTOs per service, 29 events, 78 municipios (code e.g. SAN_JUAN), parseOut; privacy test allows boolean phoneVerified |
| T108 | done | merged a111792 | HAIKU* + OPUS review | @mesero/pricing, BigInt half-up, no deps; 21 tests |
| T107 | done | merged | HAIKU* + OPUS review | @mesero/env, zod 3; Opus added rk_live_ refusal; 29 tests. Defaults chosen by agent folded into env.md. Note: web requires Stripe vars even while SUBSCRIPTION_REQUIRED=false (revisit in T209) |
| T100 | done | merged bfd323f | HAIKU + OPUS fix | 1st attempt discarded (Agent `isolation: worktree` branches from `main`; orchestrator now creates worktrees itself). Opus pinned @trpc/next + @trpc/react-query to 11.0.0-next-beta.242 (floating `@next` tag broke types). turbo 2.11.13. Legacy `.github/workflows/main.yml` is now broken until T106 |
| T004 | done | - | OPUS | 82 draft items in the GitHub Project |

## Decisions log
- 2026-12-03: platform fee off (`PLATFORM_FEE_ENABLED=false`); subscription off (`SUBSCRIPTION_REQUIRED=false`); tips outside app with public tip policy; hourly pay set by owner; Mobiscroll dropped, in-house scheduler; no background checks; one-time Terms/Privacy; Stripe processing fees absorbed by platform; failed charge -> worker still paid, restaurant suspended from posting (user approved).
- 2026-12-03: git history purge of `session.json` / `.npmrc` NOT performed (destructive, needs force-push; there is no production data). Revoking the leaked Mobiscroll token is a manual step in the Mobiscroll account.

## G1 status (DEFERRED by user 2026-12-03 to the end of the project, before go-live)
- Done: Mobiscroll registry + token removed from `.npmrc` (working tree).
- Pending (human, third-party consoles): revoke Mobiscroll token; rotate Google OAuth secret, Facebook secret, Stripe keys, `NEXTAUTH_SECRET` before anything is deployed.

## Orchestrator
- From 2026-12-03 the orchestrator runs on Opus 5.5 (before that, M0 work was done on Sonnet 5.5).
- Worktree recipe: `git worktree add ../wt-<id> -b plan/<id> migration/main`; subagent runs with no isolation and `cd`s into it. On Windows, `git worktree remove` can fail on locked node_modules: `rm -rf ../wt-<id>` then `git worktree prune`.

## Gate M1 — PASSED (2026-12-03)
`CI=1 EVENTS_TEST_DATABASE_URL=… pnpm turbo run lint test --filter=!@mesero/web --force` 14/14, `pnpm turbo run typecheck --force` 8/8 on migration/main. Schemas/roles on Neon `dev` (T104). apps/web lint still excluded (legacy prettier CRLF; retired in T290/T902). G1 deferred to end of project per user.

## Decision 2026-12-03: G3 deferred to end of project (user)
M2+ proceed with console SMS sender, `EVENT_BUS=memory`, local/Neon-dev only. Gate M2 is evaluated without G3 items (Google OAuth live sign-in, Twilio, QStash, Vercel, domain); those acceptance checks are re-run when G3 is done at the end, together with G1.
