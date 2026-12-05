# @mesero/calendar

Port **3003**. Availability and busy time for people. It stores weekly availability and imported busy blocks
(ICS), issues the ICS feed URL, and holds short-lived occupancy reservations so two shifts cannot take the same
person. It stores user IDs and restaurant references only. It does not store names or phone numbers.

## What it owns

Postgres schema `calendar` (role `svc_calendar`). Models in `prisma/schema.prisma`:

- `AvailabilityRule` (rule kinds), `AvailabilityState`, `AvailabilityShare` (which restaurant may see a
  person's availability).
- `ImportedCalendar`, `OccupancyBlock` (kinds from `OccupancyKind`; reservations expire).
- `FeedToken` (stored as an HMAC digest keyed by `FEED_TOKEN_PEPPER`), `RestaurantRef`.
- Infrastructure: `IdempotencyKey`, `OutboxEvent`, `ProcessedEvent`.

## API routes

| Route | Purpose |
|---|---|
| `/api/v1/availability`, `/api/v1/availability/me` | Read and set availability. |
| `/api/v1/availability/shares/[restaurantId]` | Share availability with one restaurant. |
| `/api/v1/availability/team` | Owner's board (T1600): shared windows and busy time elsewhere for up to 100 people of the token's restaurant. Unshared people get nothing. |
| `/api/v1/hours/me` | Weekly hours for the caller. |
| `/api/v1/imports`, `/api/v1/imports/current` | Upload an ICS file (busy times only) and remove it. |
| `/api/v1/feed-token` | Issue or regenerate the caller's ICS feed URL. The raw token is shown once. |
| `/api/feed/[token]` | Public ICS feed. One error body for every failure. Rate limit at the edge (see deploy doc). |
| `/api/v1/occupancy/check-many` | Free and busy for up to 50 (person, range) pairs. No reasons returned. |
| `/api/v1/occupancy/reserve` | Hold a person's time for the caller's restaurant. |
| `/api/v1/occupancy/[reservationId]/commit` | Turn a reservation into a shift block. |
| `/api/v1/occupancy/[reservationId]` | Release a reservation (`DELETE`, idempotent). |

Operational routes: `/api/health`, `/api/internal/events` (QStash consumer),
`/api/internal/outbox/drain` and `/api/internal/occupancy/expire` (cron secret).

## Events

- Publishes: `calendar.availability.updated`, `calendar.occupancy.reserved`, `calendar.occupancy.released`,
  `calendar.occupancy.conflict`.
- Consumes: `core.restaurant.updated`, `workforce.shift.published`, `workforce.shift.assigned`,
  `workforce.shift.changed`, `workforce.shift.cancelled`. Handler: `src/server/events/consumer.ts`.

## Environment

See [docs/env.md](../../docs/env.md) and `.env.example`. Calendar-specific variables: `ICS_MAX_BYTES`,
`ICS_MAX_OCCURRENCES`, `ICS_WINDOW_PAST_DAYS`, `ICS_WINDOW_FUTURE_DAYS`, `FEED_TOKEN_PEPPER`,
`RESERVATION_TTL_SECONDS` (default 300, hard max 600).

## Commands

```bash
pnpm --filter @mesero/calendar dev          # next dev on :3003
pnpm --filter @mesero/calendar build
pnpm --filter @mesero/calendar start
pnpm --filter @mesero/calendar lint
pnpm --filter @mesero/calendar typecheck
pnpm --filter @mesero/calendar test         # vitest run; DB tests need CALENDAR_TEST_DATABASE_URL
pnpm --filter @mesero/calendar db:generate
pnpm --filter @mesero/calendar db:migrate:dev
pnpm --filter @mesero/calendar db:migrate:deploy
```
