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
| T200 | done | merged | OPUS | Next 16.5 + React 19 (Turbopack); App Router skeleton (es-PR layout, error/not-found), lib/session (React cache), proxy.ts (optimistic cookie redirect only). Removed next-pwa + Workbox files and publicRuntimeConfig. CI: `next build` (no --no-lint in 16) |
| T201 | done | merged e0417c6 | HAIKU + OPUS review | (public) group: home + about, Header/Footer for App Router, @mesero/ui es-PR dictionary, chat removed. Opus: Tailwind content now scans src/app. Nav links /gigs, /terminos, /privacidad 404 until M5/T212 |
| T202 | done | merged with T204 | OPUS | Better Auth 1.7.29: Google + phone-first sign-up (signUpOnVerification, `.invalid` temp email), PR/US +1 only, SmsSender (Console/TwilioVerify REST), otp_send per-number/IP limits + daily alarm, DB rate limits, BotID on send-otp, no implicit linking, cookie cache 5 min. Manual sign-up verified locally with console sender |
| T204 | done | merged with T202 | OPUS | Prisma 7.10 (prisma.config.ts, adapter-pg schema core). §1 models + outbox + otp_send + Better Auth tables (CLI `auth@1.7.29`; `@better-auth/cli` is deprecated). core_baseline migration; dry-run on Neon dev PG18 as svc_core OK and rolled back (not yet applied to dev). Idempotent seed |
| T301 | done | merged | OPUS | Shift service: create/update/cancel/assign/unassign/publish, one tx each with version checks + outbox; 23P01→SHIFT_OVERLAP; claim-first Idempotency-Key (pending row, replay to concurrent duplicates, stale takeover with token, scoped per user+op); Calendar saga reserve→update→commit with release/revert compensation, typed CalendarClient + InMemoryCalendar stub. 40 tests on real PG. Also fixed getSession (headers() before getAuth) so web builds without runtime env |
| T302 | done | merged | HAIKU* | Workforce /api/v1 routes: shifts (list keyset-paginated, create, get, patch, delete, assign, unassign, publish) + staff list. lib/http.ts (Opus): route() = withServiceAuth + tenant-required + problem+json mapping (unknown errors → 500 no detail), readJson (64 KiB cap), Idempotency-Key UUID check, respond() = parseOut + Idempotent-Replayed header. Contracts: ListShiftsQuery paginated, PublishShiftsResult, ListStaffQuery, StaffList. 24 route tests (64 workforce total) |
| T303 | done | merged | HAIKU | GET /api/v1/hours: minutes per staff per ISO week (Mon 00:00 local) from ASSIGNED/PUBLISHED/COMPLETED staffed shifts, clipped to [from,to) (≤366 d), split at week boundaries, DST-correct via Intl. Zone = America/Puerto_Rico via restaurantTimeZone() (Workforce stores no zone yet). Code in src/server/hours (not src/domain). Also fixed: Prisma sessions pinned to UTC in web+workforce createPrisma. 21 tests + UTC regression (87 workforce) |
| T524 | done | merged | HAIKU + OPUS review | a11y/: arrows move one snap / change row (incl. open row), Shift+arrows resize end, Alt+Shift+arrows resize start, Enter select (also on readOnly: viewing), Delete optimistic hide + restore on reject; roving tabindex (one tab stop), focus kept after moves, neighbour after delete; Spanish live region (results + rollback, no raw errors) and Spanish dnd-kit announcements; keys help via aria-describedby; axe clean. 145 package tests |
| T526 | done | merged | HAIKU + OPUS review | components/schedule/adapter.ts (ShiftDto/StaffDto → SchedulerShift/Resource; tone precedence CANCELLED > conflict > open > GIG > DRAFT > default; CANCELLED readOnly; moveToPatch → patch / assign / unassign / reassign-and-move (two calls, moveFollowUp), resizeToPatch, createToBody); /dev/scheduler playground (60 staff, ~196 shifts, forzar 409) 404 in production. web depends on @mesero/scheduler-ui (transpiled). For T501: on a failed follow-up of reassign-and-move, reload the shift; StaffDto has no position so rows are ungrouped unless derived |
| T523 | done | merged | HAIKU + OPUS review | interactions/: dnd-kit PointerSensor (4 px) + TouchSensor (long-press 250 ms/5 px); move across time/rows incl. open row (assign/unassign), resize either edge (min one snap), drag-to-create; pure geometry/gestures + useOptimistic (apply → handler → rollback on reject); readOnly/busy disable; handles aria-hidden. Review: host rejections are not console-logged. 112 package tests (with T525); widget ≈ 20 KB gz incl. dnd-kit/date-fns (budget 60). Open: no snapped live preview during drag |
| T525 | done | merged | HAIKU + OPUS review | Agenda.tsx (days in restaurant zone, shift listed once under its service day incl. the 02:00–06:00 tail, tone/readOnly/conflict tags, "Sin turnos", tap → onSelect, no drag; review: root is a labelled region), useMediaQuery (SSR-safe), ResponsiveScheduler (< 768 px → agenda). axe clean. 47 package tests. Known: the grid renders for one frame on phones before the media query resolves (SSR-safe default) |
| T522 | done | merged | HAIKU + OPUS review | Scheduler split into Header/Row/ShiftBlock; groups in first-seen order, open row first, host totals, 2-hourly ruler in restaurant zone; every tone has a non-colour signal (tag/border/pattern); conflict reason in title + accessible name; readOnly (aria-readonly on the gridcell); print CSS; axe-core clean in jsdom (color-contrast off: jsdom can't compute). 32 package tests. Open: ruler density in narrow week columns (T525); shifts with unknown resourceId are dropped |
| T502 | done | merged | HAIKU + OPUS review | /me: Mis turnos (14 days, per ACTIVE membership; review fix: Workforce queried with staffId = membership id, userId check kept as a second guard), Mi disponibilidad (weekly editor, ONE_OFF rules preserved, per-restaurant sharing gated by requireMembership), Subir calendario (.ics, 1 MiB cap, privacy sentence), Mis horas (current week, all restaurants), feed link (URL shown once, never logged). Follow-ups: nav link to /me; FeedPanel test |
| T503 | done | merged | HAIKU + OPUS review | schedule/[restaurantId]/{gaps,hours} Server Components (OWNER/MANAGER via requireMembership, notFound otherwise); open shifts grouped by PR start day, hours per staff per week ("32 h 30 min"), ?week= Monday selector; Spanish errors only (follow-up: UNAVAILABLE → unavailable copy). Zone math via Intl (web has no @date-fns/tz). Links from the schedule page come with T501 |
| T521 | done | merged | HAIKU + OPUS review | time.ts: viewRange, locate (window end inclusive), instantAt, snapIso, durationMinutes; week range = 7 day windows (Mon 06:00 → Mon 02:00, 164 h); 20 package tests |
| T520 | done | merged | OPUS | Scheduler spike → build in-house (docs/plan/scheduler-decision.md). packages/scheduler-ui: props contract frozen (types.ts, + optional dayTotals/resourceTotals), zone-correct time.ts, memoised CSS Grid prototype with ARIA + sub-lanes + overnight split, es-PR strings; 12 tests; ~3.7 KB gz |
| T500 | done | merged | OPUS | apps/web/src/server/clients: callService (per-call ES256 token iss web/aud service/sub actor/tenant restaurant/role scopes, 5 s timeout, x-request-id, contract-validated responses, problem+json → ServiceError, outages → ServiceUnavailableError, GET-only retry on 502/503/504); workforce + calendar typed clients; actor.ts = the only place scopes are decided (shifts:write/hours:read only OWNER/MANAGER). Marketplace/Payments clients deferred to M6/M8. web 319 tests |
| T406 | done | merged | HAIKU + OPUS review | src/acceptance/calendar.acceptance.test.ts through the route handlers: E10 concurrent reserves by two restaurants → [201, 409 OCCUPIED] with no detail/ids/times, loser stays 409 after commit, adjacent slot 201; E11 uploaded .ics blocks an overlapping reserve (no event text in the 409), DELETE import frees it; Gate M4 feed lists the committed shift |
| T405 | done | migration/main 0f15e53 | OPUS (was HAIKU; saga race) | Calendar consumer: workforce.shift.* → SHIFT blocks via consumeOnce (dup/stale safe, E12) under the per-person lock; adopts a matching live reservation when the event beats the saga's commit (late commit = no-op); real clash → calendar.occupancy.conflict, nothing inserted; commit() keeps one SHIFT block per shift. core.restaurant.updated → restaurant_ref (Core now routes it to Calendar). QStash ingest route, fails closed |
| T404 | done | merged | HAIKU* + OPUS review | POST/DELETE /feed-token (32-byte base64url token, only HMAC-SHA256(pepper) stored, regenerate revokes old), public GET /api/feed/{token}: SHIFT blocks only, now−30d..+180d, ≤1000, UID shiftId@mesero, SUMMARY "Turno — {restaurant}" (or "Turno"), built with ical.js; identical 404 for every failure |
| T403 | done | merged | HAIKU + OPUS review | /availability/me GET/PUT (replace all, IANA zone check), /availability/shares/{restaurantId} PUT/DELETE (idempotent), GET /availability (tenant + shared-only 403, ≤62 days, freeOnly subtracts SHIFT/live RESERVED/IMPORTED_BUSY), /hours/me (PR week, SHIFT only). calendar.availability.updated (rules-only windows, next 60 days, ≤500; per-user version in availability_state) in the same tx. Opus: writes take the per-person lock |
| T402 | done | merged | HAIKU* + OPUS review | POST /imports (multipart, 413 on content-length and on a hard byte cap of the raw stream — Opus fix for chunked uploads), DELETE /imports/current. ical.js 2.2.1 parse-only: VTIMEZONE per file (unknown TZID → 422), floating/all-day as UTC-4, skips CANCELLED/TRANSPARENT, RRULE/EXDATE/RECURRENCE-ID inside [now−7d, now+90d], caps occurrences (ICS_MAX_OCCURRENCES) and iterator steps (50k) → 422. Stores start/end only, replaced atomically under the per-person lock. Never fetches URLs; test asserts no SUMMARY text in DB |
| T401 | done | merged | OPUS | Calendar reservation API: reserve (idempotent per restaurant+key, TTL ≤600, OCCUPIED no detail, imported busy blocks, per-person advisory lock, expired reservations dropped), commit (moving shift deletes replaced block), release (idempotent, other tenants no-op), check-many, /internal/occupancy/expire, occupancy.reserved/released events, bus routes + outbox drain. Plus Workforce HttpCalendarClient (per-request token: iss workforce, aud calendar, sub actor, tenant restaurant; 5 s timeout) replacing the T401 TODO |
| T400 | done | merged | OPUS | apps/calendar (API-only Next, /api/health, port 3003), §3 schema + shared tables + restaurant_ref + availability_state on svc_calendar; 001_occupancy_constraints_manual (see decisions); lib/http (user-level routes allowed), lib/tx (calendarTx pins search_path). CI/turbo pass CALENDAR_TEST_DATABASE_URL |
| T305 | done | merged | HAIKU + OPUS prep | src/acceptance/workforce.acceptance.test.ts (vitest include is src/**): E9 concurrent + sequential overlapping assigns via routes with an always-granting Calendar (DB constraint is the guard) → one 200, one 409 SHIFT_OVERLAP; E12 inbound duplicate/out-of-order membership events + outbound versions 1,2,3 unique ids; E21 Calendar down → create/publish OK, assign 503 UNAVAILABLE with no change and no event; bus down then up → each event once; drain route 401 without CRON_SECRET. Opus prep: UNAVAILABLE (503) error code, Workforce outbox drain route + bus routes (Appendix B). 126 workforce tests |
| T304 | done | merged | HAIKU (+Opus reassign) | Positions GET/POST; /api/internal/events (QStash-verified) → core.membership.* → StaffRef upsert via consumeOnce (duplicate/stale safe; workforceEventsDb pins search_path); time off create/list/decide; swaps create/list/decide — approval uses reassignShift (Opus: reserve → update + swap APPROVED in one tx → commit → release old; revert restores person and PENDING). Contracts: Position/TimeOff/Swap list queries+responses. 116 workforce tests |
| T300 | done | merged | OPUS | apps/workforce (API-only Next, /api/health), §2 schema + shared tables on svc_workforce, 001_shift_constraints_manual verbatim; 14 tests on real PG (WORKFORCE_TEST_DATABASE_URL): 23P01 overlap, adjacent ok, cancelled ok, GIG without rate 23514, enum parity with contracts. CI builds both apps |
| T290 | done | merged | OPUS (was HAIKU; residue only) | Most legacy removal landed in T202/T204. Swept: unused clsx, constants/municipios.ts (superseded by contracts), stray manifest.json, public/vercel.svg. No tRPC/NextAuth/requireAuth/getServerSideProps/Mobiscroll refs remain; `turbo run build` green |
| T213 | done | merged | HAIKU* + OPUS review | /r/[slug] public restaurant page: getPublicRestaurantBySlug (explicit select, listed only, slug regex), no address/phone/email; tip policy + note shown |
| T212 | done | merged | OPUS (server) + HAIKU* (UI) + OPUS review | Terms consent: termsAcceptedAt/termsVersion (BA additionalFields, input:false), consent cookie set by checkbox and recorded by the (dashboard) gate, /aceptar-terminos fallback; /terminos, /privacidad via safe markdown-subset LegalDocument (no dangerouslySetInnerHTML), "preliminary version" banner until G4 |
| T210 | done | merged | HAIKU* + OPUS review | /billing (owner-scoped, explicit selects); nav link only when SUBSCRIPTION_REQUIRED; flag off → informational "Gratis durante el lanzamiento", no checkout buttons; Large price null → "Precio por confirmar" |
| T203 | done | merged | HAIKU + OPUS review | /login: Google button + two-step phone code form (es-PR copy, a11y, 60 s resend countdown), safeNext open-redirect guard (also rejects backslashes/control chars). Note: libphonenumber `max` metadata (~145 KB) in the login bundle; consider `min` later |
| T205 | done | merged | OPUS | server/authz: requireMembership/requireOwner (DB read per request), canRevealPhone/revealPhone (ACTIVE OWNER + live grant; HIRE grant needs ACTIVE source membership; access log in same tx; uniform 404). E1–E6, E8 on real Postgres (CORE_TEST_DATABASE_URL, throwaway schema per file) |
| T206 | done | merged | HAIKU* + OPUS review | Owner flows: create/update restaurant (slug server-side, tip policy + note ≤280 + preview, isListed), invites (hash only, link shown once, revoke scoped to restaurant). Dashboard layout + /restaurants pages |
| T207 | done | merged | OPUS | Hiring state machine (Appendix D, actor per edge), single-use invite redemption, HIRE grants created/revoked, outbox events in the same tx, seat limits only with SUBSCRIPTION_REQUIRED, concurrent-hire safety, invite purge cron route. actions/hiring.ts ready for T208 |
| T209 | done | merged | OPUS | Billing (switchable): webhook with signature check, StripeEvent dedupe, re-fetch-subscription sync (no regression), never touches roles; startCheckout refused while flag off; hasEntitlement. stripe 23 / API 2026-11-18 |
| T208 | done | merged | HAIKU* + OPUS review | /team/[restaurantId] (owner-only, privacy-safe selects, reveal button only on ACTIVE rows), /join and /join/[token] (visibility notice, no server lookup before click). Opus: revealPhoneAction; /join added to proxy-protected paths |
| T211 | done | merged | OPUS | restaurant.updated (public fields) and phone_verified (Notifications only) wired; bus routes per Appendix B; drain (every minute) + QStash ingest routes, both fail closed; exactly-once integration test |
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

## G3 progress (2026-12-03, user authorized Google sign-in setup)
Google Cloud project `mesero-dev` (id mesero-dev-516617), Auth Platform External/Testing, user added as test user, Web client `mesero-web-localhost` (origin http://localhost:3000, redirect /api/auth/callback/google). User pasted client id/secret into apps/web/.env.local (never through the agent). Live Google sign-in PASSED locally 2026-12-03: consent box → Google account chooser (MeseroPR (dev)) → back on /restaurants; DB: user + google account row, emailVerified, no phone, termsVersion recorded, 1 live session, not platform admin. Gate M2 Google item satisfied for local; re-check on preview/prod domains with the rest of G3. Worktrees get fake Google values only. Production/preview redirect URIs come with the Vercel domain (rest of G3).

## Gate M2 — PASSED except deferred items (2026-12-03)
Automated (on migration/main 4e60d18): lint+test 18/18, typecheck 9/9, `next build`, `turbo run build`. Named acceptance tests all green against real Postgres: E1–E6, E8 (authz), E7 (new: 50 sign-in codes through the real Better Auth handler with production rate limits; per-IP 3/min, per-number 5/h even across 50 IPs; non-+1 refused), E13, E14 (Stripe webhook), E28 (flag off refuses checkout without calling Stripe).
Manual walkthrough in Chrome, local dev + local PG, fake +1787555 numbers, console SMS sender: consent checkbox gates both sign-in buttons → owner phone sign-in → create restaurant (Ponce, POOLED + note) → staff invite link → logged-out /join redirects to /login with next → second user signs in, joins (PENDING, no phone shown) → second user gets uniform 404 on /team → owner hires (ACTIVE) → owner reveals phone. DB: 1 ACTIVE membership, 1 live grant, exactly 1 contact_access_log row, outbox restaurant.updated + membership.activated + contact_grant.created. Flag off: no Facturación nav, /billing informational only.
Deferred / pending: Google sign-in on deployed domains (G3; local passed, see G3 progress), Stripe test checkout with the flag ON (needs a sk_test key + test prices in apps/web/.env.local from the user; covered meanwhile by webhook/action tests), G4 legal text (DEFERRED by user 2026-12-03 to the end of the project, with G1/G3; placeholder + banner until then), G1, G3.

## Gate M1 — PASSED (2026-12-03)
`CI=1 EVENTS_TEST_DATABASE_URL=… pnpm turbo run lint test --filter=!@mesero/web --force` 14/14, `pnpm turbo run typecheck --force` 8/8 on migration/main. Schemas/roles on Neon `dev` (T104). apps/web lint still excluded (legacy prettier CRLF; retired in T290/T902). G1 deferred to end of project per user.

## Decision 2026-12-03: G3 deferred to end of project (user)
M2+ proceed with console SMS sender, `EVENT_BUS=memory`, local/Neon-dev only. Gate M2 is evaluated without G3 items (Google OAuth live sign-in, Twilio, QStash, Vercel, domain); those acceptance checks are re-run when G3 is done at the end, together with G1.

## Gate M4 — PASSED (2026-12-03)
On migration/main after the T406 merge: lint+test+typecheck 33/33, build 3/3 (`--force`; calendar 141, workforce 130, web 306 tests). Two restaurants cannot both book one worker (E10 through the routes, plus the DB exclusion constraint); an uploaded .ics blocks that time (E11); the worker's feed lists confirmed shifts (GateM4_feed test). Calendar is not deployed (G3); Workforce uses it over HTTP when CALENDAR_URL is set. No HUMAN item at this gate.

## Decisions 2026-12-03 (M4)
- **Exclusion constraint deviation (T400):** `EXCLUDE USING gist (user_id WITH =, (COALESCE(source_id, id)) WITH <>, tstzrange(start_at, end_at, '[)') WITH &&) WHERE kind IN ('SHIFT','RESERVED')`. Blocks of the same shift may overlap, so moving a staffed shift can reserve its new time before the old block goes. Plus CHECKs for row shape per kind and availability rule shape, wrapped in COALESCE(…, false) because a NULL CHECK passes.
- **One per-person advisory lock** `hashtext('calendar.user:' || userId)` for reserve, commit, release, expiry, ICS import, availability writes and the shift-event consumer. Take it with `$executeRaw` (it returns void, which `$queryRaw` cannot read).
- **Reservation idempotency** is scoped per restaurant (`<restaurantId>:<key>` in occupancy_block.idempotency_key). A retry after expiry reserves afresh.
- **Calendar keeps restaurant names** (restaurant_ref, from core.restaurant.updated) only for the worker feed title.
- Unknown TZID without VTIMEZONE in an .ics → 422 (Google/Apple exports always include VTIMEZONE).
- Workforce → Calendar: one HttpCalendarClient per request, bound to the acting user and restaurant. `shiftDeps(actor)`.
- Follow-ups: Workforce ignores calendar.occupancy.* for now (nothing to do until conflicts are surfaced in the UI, M5/M7); Vercel schedules for Calendar expire/drain and Workforce drain come with deployment (G3); IMPORTED_BUSY overlapping an existing SHIFT is allowed (Workforce is the source of truth for shifts).

## Gate M3 — PASSED (2026-12-03)
On migration/main after the T305 merge: lint+test+typecheck 30/30 (`--force`). Overlap impossible at the DB level: exclusion constraint tests (T300, raw SQL 23P01) and E9 through the routes with a Calendar that grants everything. Hours match hand-computed fixtures incl. a Sunday-night shift and DST (T303). No HUMAN item at this gate.

## Decisions 2026-12-03 (M3, T305)
- **New error code `UNAVAILABLE` (503):** a dependency is down, nothing changed, retry is safe. Workforce returns it when Calendar reserve fails for any reason other than OCCUPIED and when a Calendar commit fails and the change is reverted (was 500 INTERNAL).
- **E21 reading:** with Calendar down, Workforce keeps working for everything that does not need occupancy (create/update/publish/cancel unstaffed shifts, time off, listing). Assigning is refused with 503 rather than risk a cross-restaurant double booking (locked product rule beats "still assigns").
- Workforce outbox drain route `/api/internal/outbox/drain` (CRON_SECRET, fails closed) added; its schedule is wired with deployment (G3), like Core's.
- Acceptance tests live under `src/acceptance/` (not `tests/`), because every app's vitest include is `src/**`.

## Decisions 2026-12-03 (M3, T304)
- **Authorization inside Workforce is scope-based:** Core gives owners/managers `shifts:write`, staff `shifts:read`. Staff create time off/swaps for themselves (their ACTIVE StaffRef in the tenant) and list only their own; deciding needs `shifts:write`; nobody decides their own request (403 FORBIDDEN). Core must enforce this when minting tokens (to do when web calls Workforce).
- Swaps require `toStaffId` for now (DB column NOT NULL; contract allows null). One PENDING swap per shift (row lock). Approval reassigns through `reassignShift`.
- Follow-ups: ending a membership leaves that person's future shifts assigned; time-off approval does not touch shifts or Calendar.

## Decisions 2026-12-03 (M3, T303)
- **Prisma sessions pinned to UTC** (`options: '-c timezone=UTC'` in createPrisma, web + workforce; every future service must do the same). Found in T303: @prisma/adapter-pg sends Dates without an offset and drops the offset when reading timestamptz, so under a non-UTC session (local PG16 cluster is America/La_Paz) writes were stored +4 h and reads returned −4 h. Neon defaults to UTC, so deployed data is unaffected; **local dev rows written before this fix (M2 walkthrough data in neondb) are 4 h off** and are disposable.
- Hours use a fixed zone (America/Puerto_Rico) until Workforce mirrors Restaurant.timezone (e.g. from core.restaurant.updated).

## Decisions 2026-12-03 (M3, T302)
- Every Workforce route requires a token with `tenant` (403 FORBIDDEN_TENANT otherwise); restaurantId in query/body must equal it; shift-id routes return 404 for other tenants.
- Until Calendar exists (T401), a **production** Workforce answers 500 INTERNAL to anything needing occupancy (assign, staffed create, moving a staffed shift); dev/test use the in-memory stub. Replace in lib/deps.ts with the HTTP client in T401.
- Follow-ups noted in review: listShifts does ~2N+1 queries (batch toDto later); DELETE /shifts/{id} has no version check (matches spec).

## Decisions 2026-12-03 (M3, T301)
- Shift status rules (spec implicit): DRAFT may be staffed or open; publish DRAFT→ASSIGNED (staffed) / PUBLISHED (open); assign PUBLISHED→ASSIGNED (DRAFT stays DRAFT); unassign ASSIGNED→PUBLISHED; CANCELLED/COMPLETED final.
- Events: staffing → .assigned; publish → .published; cancel → .cancelled; everything else (create open, update, unassign, compensation revert) → .changed.
- Calendar contract extended: ReserveOccupancyBody.replacesReservationId (moving a staffed shift ignores its own block; the old block is released on commit). api.md updated. Must be implemented in T4xx.
- Assign by userId (gig worker) requires an ACTIVE StaffRef for that user in the restaurant (synced from Core memberships later).
- Idempotency stores only successful responses; DELETE /shifts/{id} is naturally idempotent (no key).

## Decisions 2026-12-03 (M2)
- **Next.js 16 / React 19** for apps/web (T200); all new service apps start on 16.
- **Prisma 7.10** (stable; npm `latest` tag points at 8.0 RC). URLs in prisma.config.ts; runtime via @prisma/adapter-pg. `migrate dev` no longer runs generate/seed in 7 — run `prisma generate` explicitly.
- **T202 before T204 merged as one branch**: the seed needs Better Auth's `user` table.
- **Legacy removal pulled forward from T290**: the new Core schema breaks every legacy tRPC/NextAuth file, so they were deleted in T202/T204 (no production data). T290 is reduced to a final sweep. apps/web now strict TS + shared ESLint; CI lints and tests it.
- **Local dev DB**: PG16 cluster bootstrapped with infra/sql (see infra/README.md). The core baseline is NOT yet applied to Neon dev (needs svc_core login credentials on dev; do with G1/G3 at the end or when a deployed preview needs it).
- **Seat limits (user, 2026-12-03):** Small 8, Medium 20, Large unlimited (stored as int4 max). Seats = ACTIVE non-owner members. Only enforced when `SUBSCRIPTION_REQUIRED=true`.
- **Invite acceptance re-opens** ENDED / REJECTED / INVITED memberships as PENDING (a new invite is an explicit owner action); ACTIVE members get ALREADY_MEMBER and the invite stays usable. Invites are single-use; OWNER-role invites are refused.
- **Stripe webhook** re-fetches the subscription instead of trusting event bodies (ordering-proof); events for a subscription id already bound to another restaurant are ignored.
- **Web DB tests** use `CORE_TEST_DATABASE_URL` (throwaway schema per test file with all migrations applied); required in CI.
- **Outbox drain schedule is an env switch (user, 2026-12-03):** `OUTBOX_DRAIN_SCHEDULE=daily|minute`, read by `apps/web/vercel.ts` at build time (vercel.json replaced). Staying on Vercel Hobby with `daily` for now; switch to `minute` on Pro.
- **phone_verified is emitted on every phone verification** (best-effort, never blocks sign-in); consumers upsert by version (verification time in seconds).
