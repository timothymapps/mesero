# @mesero/web (Core)

Port **3000**. The Core service and the owner and worker UI. It owns identity, restaurants, memberships, invites,
contact grants and billing. Other services hold opaque user and restaurant IDs and learn about changes through
events.

## What it owns

Postgres schema `core` (role `svc_core`). Prisma models in `prisma/schema.prisma`:

- Identity: `User`, `Session`, `Account`, `Verification`, `RateLimit`, `OtpSend` (Better Auth tables and OTP
  abuse tracking).
- Restaurants: `Restaurant`, `Membership` (status `INVITED`, `PENDING`, `ACTIVE`, `ENDED`, `REJECTED`; role
  `OWNER`, `MANAGER`, `STAFF`), `Invite`.
- Contact: `ContactGrant` (reason `HIRE` or `BOOKING`, with an expiry), `ContactAccessLog`.
- Billing: `BillingAccount`, `Subscription`, `StripeEvent`.
- Events: `OutboxEvent`, `ProcessedEvent`.

Phone numbers are read in one place only: `revealPhone` in `src/server/authz/core.ts`, called from
`src/actions/contact.ts`. It requires the viewer to be the `ACTIVE` `OWNER` of the restaurant and a live,
unrevoked, unexpired contact grant. Every reveal writes a `ContactAccessLog` row.

## API routes

Most UI traffic uses server actions and pages. The route handlers are:

| Route | Purpose |
|---|---|
| `/api/auth/[...all]` | Better Auth (Google, phone OTP). |
| `/api/webhooks/stripe` | Stripe Billing (subscription) webhook. |
| `/api/internal/events` | QStash consumer for inbound events. |
| `/api/internal/outbox/drain` | Outbox drain. `GET` or `POST` with `Authorization: Bearer $CRON_SECRET`. |
| `/api/internal/invites/purge` | Scheduled invite cleanup (cron secret). |

Pages are under `src/app`: `(auth)/login`, `(dashboard)/*` (owner and worker areas), `(public)/gigs`, and
`(public)/r/[slug]`.

## Events

- Publishes (outbox): `core.restaurant.updated`, `core.membership.activated`, `core.membership.ended`,
  `core.user.phone_verified`, `core.contact_grant.created`, `core.contact_grant.revoked`.
- Consumes: `marketplace.match.confirmed`. It creates a `BOOKING` contact grant so the owner can reach the worker
  after the shift. `marketplace.profile.updated` upserts `worker_profile_ref` (who has a worker profile, for the
  sidebar). Handler: `src/server/events/consumer.ts`.

## Environment

Copy `.env.example` to `.env` and `.env.local`. Variable meanings: [docs/env.md](../../docs/env.md) and
[docs/plan/env.md](../../docs/plan/env.md). Local setup is in the root [README.md](../../README.md).

Sign-in: Google needs real OAuth values. Phone sign-in works with `SMS_PROVIDER=console`, which prints the code
to the server log. `SMS_PROVIDER=twilio` uses Twilio Verify.

## Commands

```bash
pnpm --filter @mesero/web dev            # next dev on :3000
pnpm --filter @mesero/web build
pnpm --filter @mesero/web start          # after build
pnpm --filter @mesero/web lint
pnpm --filter @mesero/web typecheck
pnpm --filter @mesero/web test           # vitest run
pnpm --filter @mesero/web test:e2e       # playwright test
pnpm --filter @mesero/web db:generate
pnpm --filter @mesero/web db:migrate:dev      # local; uses SHADOW_DATABASE_URL
pnpm --filter @mesero/web db:migrate:deploy   # release job
pnpm --filter @mesero/web db:seed             # fake dev data; refuses production
```

Notes:

- `prisma.config.ts` takes the migration URL from `DIRECT_URL`. The runtime client uses `DATABASE_URL`.
- `AGENTS.md` in this folder says this Next.js version differs from older versions. Read the bundled docs in
  `node_modules/next/dist/docs/` before changing framework code.
