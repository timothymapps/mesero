# @mesero/workforce

Port **3002**. Shift scheduling for a restaurant: positions, shifts, assignment and booking, swaps, time off and
hours. It has no user identity of its own. It works with user IDs that Core provides.

## What it owns

Postgres schema `workforce` (role `svc_workforce`). Models in `prisma/schema.prisma`:

- `Position` (position codes and their settings), `StaffRef` (a membership snapshot, kept current by events),
  `Shift` (status and source enums), `TimeOffRequest`, `SwapRequest`.
- Infrastructure: `IdempotencyKey`, `OutboxEvent`, `ProcessedEvent`.

## API routes (`/api/v1`, service token required)

| Route | Purpose |
|---|---|
| `/api/v1/positions` | Positions. |
| `/api/v1/shifts` | List and create shifts. |
| `/api/v1/shifts/publish` | Publish draft shifts. |
| `/api/v1/shifts/[id]` | Read and update one shift. |
| `/api/v1/shifts/[id]/assign` | Owner assigns a worker. |
| `/api/v1/shifts/[id]/book` | Books a worker onto an open GIG shift (called by Marketplace only). |
| `/api/v1/shifts/[id]/unassign` | Remove an assignment. |
| `/api/v1/staff` | Staff list. |
| `/api/v1/swaps`, `/api/v1/swaps/[id]/decision` | Shift swap requests and decisions. |
| `/api/v1/time-off`, `/api/v1/time-off/[id]/decision` | Time-off requests and decisions. |
| `/api/v1/hours` | Hours. |

Operational routes: `/api/health`, `/api/internal/events` (QStash consumer), `/api/internal/outbox/drain`
(cron secret).

Callers authenticate with an ES256 service token (`withServiceAuth` from `@mesero/service-auth`). Routes check the
tenant and scopes they require.

## Events

- Publishes: `workforce.shift.published`, `workforce.shift.assigned`, `workforce.shift.changed`,
  `workforce.shift.cancelled`.
- Consumes: `core.membership.activated`, `core.membership.ended` (updates `StaffRef`). Handlers:
  `src/server/events/consumer.ts`.

Outgoing calls: `src/lib/calendar-http.ts` calls the Calendar service for availability and occupancy.

## Environment

See [docs/env.md](../../docs/env.md) and `.env.example`. Set `SERVICE_JWT_PRIVATE_KEY`, `SERVICE_PUBLIC_KEYS`,
`CALENDAR_URL`, `CORE_URL` and the `*_URL` values for the services you call.

## Commands

```bash
pnpm --filter @mesero/workforce dev          # next dev on :3002
pnpm --filter @mesero/workforce build
pnpm --filter @mesero/workforce start
pnpm --filter @mesero/workforce lint
pnpm --filter @mesero/workforce typecheck
pnpm --filter @mesero/workforce test         # vitest run; DB tests need WORKFORCE_TEST_DATABASE_URL
pnpm --filter @mesero/workforce db:generate
pnpm --filter @mesero/workforce db:migrate:dev
pnpm --filter @mesero/workforce db:migrate:deploy
```

Migrations must be backward compatible with the code currently live. See [docs/deploy.md](../../docs/deploy.md).
