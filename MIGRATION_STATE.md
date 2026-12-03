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

## Tasks
| id | status | branch | executor | notes |
|---|---|---|---|---|
| T000 | done | - | HUMAN/OPUS | tools installed; G1 deferred to end |
| T001 | done | migration/main | OPUS | baseline not run: legacy `pnpm install` is expected to fail now that the Mobiscroll registry token was removed from `.npmrc` |
| T002 | done | migration/main | OPUS (did it directly) | tsc OK, `next build --no-lint` OK; lint has legacy CRLF/prettier errors |
| T003 | done | dev | OPUS | dev branch + extensions + overlap smoke test PASSED; roles/schemas applied via T104 |
| T104 | done | migration/main | OPUS | infra/sql applied to `dev`: 6 schemas owned by svc_* roles (NOLOGIN until 02_role_passwords.sql); verified cross-schema read denied + public create blocked. Roles created in SQL, not Neon API (API roles join neon_superuser) |
| T100 | doing | plan/T100 | HAIKU | 1st attempt discarded: Agent `isolation: worktree` branched from `main`, not `migration/main`. Orchestrator now creates worktrees itself |
| T004 | done | - | OPUS | 82 draft items in the GitHub Project |

## Decisions log
- 2026-12-03: platform fee off (`PLATFORM_FEE_ENABLED=false`); subscription off (`SUBSCRIPTION_REQUIRED=false`); tips outside app with public tip policy; hourly pay set by owner; Mobiscroll dropped, in-house scheduler; no background checks; one-time Terms/Privacy; Stripe processing fees absorbed by platform; failed charge -> worker still paid, restaurant suspended from posting (user approved).
- 2026-12-03: git history purge of `session.json` / `.npmrc` NOT performed (destructive, needs force-push; there is no production data). Revoking the leaked Mobiscroll token is a manual step in the Mobiscroll account.

## G1 status (DEFERRED by user 2026-12-03 to the end of the project, before go-live)
- Done: Mobiscroll registry + token removed from `.npmrc` (working tree).
- Pending (human, third-party consoles): revoke Mobiscroll token; rotate Google OAuth secret, Facebook secret, Stripe keys, `NEXTAUTH_SECRET` before anything is deployed.

## Orchestrator
- From 2026-12-03 the orchestrator runs on Opus 5.5 (before that, M0 work was done on Sonnet 5.5).
