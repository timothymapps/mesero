# @mesero/marketplace

Port **3004**. The gig marketplace: worker profiles, restaurant postings, the public gig board, offers and
applications, matches, ratings and reports. It creates open GIG shifts in Workforce when a posting goes up and
books a worker onto a shift when a match is confirmed.

## What it owns

Postgres schema `marketplace` (role `svc_marketplace`). Models in `prisma/schema.prisma`:

- `WorkerProfile`, `WorkerAvailability`, `RestaurantPublic` (the public view of a restaurant), `Block`.
- `Posting` (status enum `PostingStatus`), `Offer` (kinds and statuses), `Match` (status `MatchStatus`),
  `PaymentHold`.
- `Rating`, `Report`, `Recommendation` (cached FILL_GAPS and PREFERENCES results).
- Infrastructure: `RateLimitBucket`, `IdempotencyKey`, `OutboxEvent`, `ProcessedEvent`.

Matching rules are pure functions in `packages/matching`. Pay quotes come from `packages/pricing`.

## API routes (`/api/v1`)

| Route | Purpose |
|---|---|
| `/api/v1/gigs`, `/api/v1/gigs/[id]` | Public gig board and one public gig. No auth; rate-limited per IP. |
| `/api/v1/profile/me` | Worker's own profile. The user is always the token subject. |
| `/api/v1/postings`, `/api/v1/postings/[id]` | Owner postings: list, create, edit rate while open, cancel. |
| `/api/v1/applications` | A worker applies to a public posting. |
| `/api/v1/offers`, `/api/v1/offers/[id]/respond` | Restaurant-to-worker offers and accept or decline. |
| `/api/v1/matches`, `/api/v1/matches/[id]/complete` | List matches; mark a booked shift as worked. |
| `/api/v1/ratings` | Rate a completed match (edit within 24 h). Parties only. |
| `/api/v1/blocks`, `/api/v1/blocks/restaurant` | Block a restaurant (worker) or a worker (restaurant). |
| `/api/v1/reports` | File a report. Reports are never readable through the API. |
| `/api/v1/search/workers` | Owner or manager worker search. Tenant required. |
| `/api/v1/recommendations/for-me` | Ranked open postings for the caller. |
| `/api/v1/recommendations/gaps/[postingId]` | Ranked workers for one open posting. |

Operational routes: `/api/health`, `/api/internal/events` (QStash consumer), `/api/internal/outbox/drain`,
`/api/internal/matches/retry`, `/api/internal/offers/expire`, `/api/internal/postings/expire`,
`/api/internal/recommendations/refresh` (all cron secret).

## Events

- Publishes: `marketplace.posting.created`, `.posting.cancelled`, `.posting.filled`, `marketplace.offer.created`,
  `.offer.accepted`, `.offer.declined`, `.offer.expired`, `marketplace.match.created`, `.match.confirmed`,
  `.match.failed`, `.match.completed`, `marketplace.rating.created`, `marketplace.profile.updated` (every profile
  save; ids and flags only, to Core).
- Consumes: `core.restaurant.updated`, `calendar.availability.updated`, `payments.charge.succeeded`,
  `payments.charge.failed`, `payments.payout.created`. Handler: `src/server/events/consumer.ts`.
- Calls: Workforce (shift create and book) and Calendar (availability and reservations) over HTTP with service
  tokens (`src/lib/workforce-http.ts`, `src/lib/calendar-http.ts`).

## Environment

See [docs/env.md](../../docs/env.md) and `.env.example`. Marketplace-specific: `FEATURE_PUBLIC_GIG_BOARD`,
`GIGS_RATE_LIMIT_PER_IP_MINUTE`, `MIN_HOURLY_RATE_CENTS` (rate floor; set by a human after counsel review),
`OFFER_TTL_HOURS`.

## Commands

```bash
pnpm --filter @mesero/marketplace dev          # next dev on :3004
pnpm --filter @mesero/marketplace build
pnpm --filter @mesero/marketplace start
pnpm --filter @mesero/marketplace lint
pnpm --filter @mesero/marketplace typecheck
pnpm --filter @mesero/marketplace test         # vitest run; DB tests need MARKETPLACE_TEST_DATABASE_URL
pnpm --filter @mesero/marketplace db:generate
pnpm --filter @mesero/marketplace db:migrate:dev
pnpm --filter @mesero/marketplace db:migrate:deploy
```
