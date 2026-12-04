# Security review (T901, 2026-12-04)

Scope: `migration/main` at the T900 merge, plus the fix in this card. Method: the code itself, not card summaries.
Every check below lists what was looked at, what was found and its status.

## Summary

| # | Area | Result | Status |
|---|------|--------|--------|
| F1 | CSP / security headers | Web sent **no** CSP, framing, HSTS or nosniff headers | **Fixed** in T901 |
| F2 | Dependencies (`zod` < 4.6.6, GHSA-mrhx-c7xc-m3w5) | Memory exhaustion on oversized constrained collections; no 3.x patch | **Fixed** (2026-12-04): zod 4.6.7 everywhere; every input array capped, enforced by a test |
| F3 | Dependencies (dev/CLI only) | eslint chain (brace-expansion, flatted), vitest (esbuild, terser), Prisma CLI (lodash, effect) | Accepted: not in the runtime bundle |
| F4 | ICS feed has no rate limit | Unguessable token, one indexed lookup per request | **Accepted** by the user (2026-12-04), with the Vercel WAF rule in `docs/deploy.md` |
| F5 | `payments:admin` has no issuer | Admin dispute/write-off routes unreachable in practice | Accepted (recorded in T805); refunds via Stripe Dashboard |

Nothing else found. E25 (secrets scan) passes in CI (`tests/acceptance`).

## Authorization on every route

- **Service routes** (5 services, 60 handlers): each is `route([scopes], …)`, or one of: `eventsIngestRoute` (QStash
  signature), `outboxDrainRoute` / cron routes (`hasCronSecret`), Stripe webhooks (`constructEvent`), Twilio inbound
  (HMAC), health, or public by design (`/api/v1/gigs*`, `/api/feed/[token]`). Inventory taken with a grep over every
  `route.ts`; none unprotected.
- **Tenant**: the service token carries `tenantId` only after the web app's `requireMembership`; services compare it
  with the resource's `restaurantId` (e.g. workforce `FORBIDDEN_TENANT` / `NOT_FOUND`), and each service has
  cross-tenant acceptance tests.
- **Web server actions** (14 files): every exported action calls `requireUser` / `requireMembership` / `getSession`
  directly or through a per-file helper (`authorize`, `restaurantSide`, `managerContext`, `run`). Checked per export.
- **Pages**: the dashboard layout calls `requireUser()`; `proxy.ts` is only a convenience redirect and grants nothing.
- **Legacy**: tRPC (incl. the public `signIn.createUser`), NextAuth, the WS server, Mobiscroll and the session-dump
  debug code are no longer tracked. A local, untracked `session.json` remains on the developer machine only.

## Phone exposure

Every `phoneNumber` / `phoneE164` reference outside tests was read:
- The only path that returns another user's phone is `revealPhoneAction` → `server/authz` `revealPhone`
  (owner + live grant + verified phone, logged in `ContactAccessLog`; uniform refusal). E1–E5.
- `core.user.phone_verified` is routed to Notifications only; Notifications stores it in `SmsContact` to send SMS.
- Team page selects `phoneNumberVerified` only. No DTO, search result or other event carries a phone (E6).
- Logs: `@mesero/observability` redacts `phoneNumber` / `phoneE164`; the console SMS sender masks the number.

## Uploads and SSRF

- ICS import: `content-length` precheck **and** a streamed hard cap (`readCapped`) at `ICS_MAX_BYTES` + 16 KB, then a
  file-size check. Parsing happens after the cap.
- No server-side `fetch` takes a user-supplied URL (only the Twilio senders, Verify and Messaging, and the QStash publisher, all with fixed configured hosts).
  Restaurant logo URLs are rendered by the browser, never fetched by a server. **No SSRF surface.**

## SMS abuse

- OTP send: per-phone and per-IP limits in a Postgres advisory-locked store (`otp-limits.ts`, E7), Better Auth rate
  limits (`send-otp` 3/min, `verify` 10/min, database storage), BotID on sign-in, canonical-phone validation with an
  allowed country-code list. Twilio Verify does the code in production.
- Inbound STOP/START: signature verified before any write.

## Webhooks and internal endpoints

- **QStash** (`verifyQStashSignature`): HS256 with current + next key, issuer `Upstash`, `sub` must equal this
  service's URL, body SHA-256 must match; missing keys throw → 401 (fails closed). Consumers dedupe per event id
  and per aggregate version, so a replay inside the JWT lifetime is a no-op.
- **Stripe platform + Connect**: raw body, `constructEvent` with the per-endpoint secret; the Stripe client is built
  before the signature check so a missing key is a 500, not a "bad signature". Effects re-read the object from Stripe.
- **Twilio inbound**: HMAC-SHA1 over URL + sorted params, `timingSafeEqual`; no token → 401; no provider → 404.
- **Cron routes**: `hasCronSecret` (bearer `CRON_SECRET`).

## Public endpoints and rate limits

- `/api/v1/gigs*`: per-visitor rate limit (`marketplace/src/lib/rate-limit.ts`); DTO has no address/contact (E29).
- `/api/feed/[token]`: token format check, HMAC lookup, one body for every failure. No rate limit (F4).
- Better Auth endpoints: database-backed rate limits (above).

## CSP and headers (F1, fixed)

`apps/web/src/lib/security-headers.ts`, applied to every path in `next.config.ts` (`poweredByHeader: false`):
- CSP: `default-src 'self'`; scripts from self + Stripe.js (`js.stripe.com`, `*.js.stripe.com`); frames only Stripe
  (`js`, `*.js`, `hooks` for 3-D Secure); `connect-src` self + `api.stripe.com`; `object-src 'none'`;
  `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`; `upgrade-insecure-requests`. Origins per
  Stripe's CSP guide. `vercel.live` only when `VERCEL_ENV=preview`; `'unsafe-eval'` only outside production.
- `script-src` keeps `'unsafe-inline'`: the pages are static (no per-request nonce). A nonce-based CSP would force
  dynamic rendering of every page; revisit if a third-party script is ever added.
- Also: HSTS (2 years, subdomains), `X-Frame-Options: DENY`, `nosniff`, `strict-origin-when-cross-origin`,
  `Permissions-Policy` (camera/mic/geolocation/topics off; payment self + Stripe), COOP `same-origin-allow-popups`.
- Verified: production build served with `next start`, headless Chrome loaded `/`, `/login`, `/about`, `/terminos`,
  `/privacidad`, `/gigs`: headers present, **0 CSP violations**. The card form (signed-in) is to be checked in the
  live Stripe run (T800 / M8 live).
- Service apps are JSON APIs called server-to-server; they get no browser CSP.

## Secrets

- `tests/acceptance/src/E25_secrets.test.ts` (runs in CI): live/test Stripe keys, webhook secrets, private keys,
  Google client secrets, AWS keys, registry tokens, Twilio auth tokens, VAPID private keys; reports `file:line` only.
  Also asserts no session dumps / `.env*` are tracked and no Mobiscroll registry reference remains.
- `.npmrc` contains only `enable-pre-post-scripts=true`. The only key-shaped match in the tree is the
  `-----BEGIN PRIVATE KEY-----\nFAKE` placeholder in `apps/web/.env.example`.

## Dependency audit (`pnpm audit --prod`, 2026-12-04)

17 advisories at review time. Runtime-relevant: **zod** only (F2, since fixed; see below): `@mesero/contracts`, `@mesero/env` and `apps/web` use zod 3.22.4,
and the advisory is fixed only in 4.6.6. Exposure is bounded: Vercel caps function request bodies at 4.5 MB, server
actions at 1 MB (Next default) and ICS uploads by the streamed cap. Most contract arrays (24, e.g. availability
`rules`, `sharedWith`, profile `positions` / `townCodes`) have **no** `.max()`; adding caps is cheap hardening for
the zod 4 card. Follow-up: migrate to zod 4 (contracts + env + web) and add array caps, as its own card. The rest (F3) come in through eslint, vitest and the
Prisma CLI, which do not ship in the deployed functions.

### F2 fix (2026-12-04)

`@mesero/contracts`, `@mesero/env` and `apps/web` moved to zod 4.6.7 (`@hookform/resolvers` 5); every resolved
`zod` in the lockfile is 4.6.7 and `pnpm audit --prod` no longer lists it (15 advisories left, all F3, dev-only).
Behavior kept from zod 3 on purpose: `Uuid` and event ids use `z.guid()` (zod 4's `uuid()` is RFC-strict);
notification `channels` is a `z.partialRecord` (an enum-keyed `z.record` is exhaustive in zod 4). The four uncapped
input arrays (`PutProfileBody` positions, towns, days, bands) are capped at the number of distinct values, and
`packages/contracts/src/input-caps.test.ts` fails if any `*Body` / `*Query` / `*Input` schema gains an uncapped
array. The privacy walker was ported to zod 4 internals, with self-tests for every wrapper it must see through.

## Follow-ups

1. Done 2026-12-04: F4 accepted; F2 goes to the zod 4 migration.
2. T903: Vercel WAF rate-limit rule for `/api/feed/*` on calendar; confirm HSTS on the custom domain.
3. Done 2026-12-04: zod 4 migration with input array caps (F2).
4. Live Stripe run: confirm the card form and 3-D Secure work under the CSP.
