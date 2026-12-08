# REST API specification

> Part of `MIGRATION_PLAN.md`. Shapes are written as TypeScript-flavoured Zod; the real schemas live in `packages/contracts` (T102) and are the single source of truth once written. If this file and `contracts` disagree, **contracts win** and this file must be fixed.

## Conventions
- Base path `/api/v1` on every service app. JSON only. UTF-8.
- **Auth:** every endpoint requires `Authorization: Bearer <service JWT>` (see `packages/service-auth`) unless marked **public** or **webhook**. The token carries `iss` (caller service), `aud` (this service), `sub` (acting user id), optional `tenant` (restaurant id) and `scope[]`.
- **Tenant rule:** if a route has a `restaurantId`, the token's `tenant` must equal it (except routes that are explicitly user-level).
- **Idempotency:** every `POST` that creates or changes state accepts `Idempotency-Key: <uuid>`. Same key + same body → same response. Same key + different body → `409 IDEMPOTENCY_CONFLICT`.
- **Pagination:** keyset. Query `limit` (default 25, max 100), `cursor`. Response `{ items: T[], nextCursor: string | null }`.
- **Errors:** `{ type: string, title: string, status: number, detail?: string, code: ErrorCode, fields?: Record<string,string> }`.
  `ErrorCode` = `VALIDATION | UNAUTHENTICATED | FORBIDDEN | FORBIDDEN_TENANT | SELF_DECISION | NOT_FOUND | CONFLICT | IDEMPOTENCY_CONFLICT | SHIFT_OVERLAP | OCCUPIED | WORKER_BUSY | RATE_LIMITED | PAYMENT_REQUIRED | PAYOUTS_NOT_ENABLED | RATE_BELOW_MINIMUM | UNPROCESSABLE | POSITION_ARCHIVED | BEYOND_HORIZON | INTERNAL | UNAVAILABLE` (source: `packages/contracts/src/common.ts`).
  `UNAVAILABLE` (503) means a service this call depends on is down; nothing was changed and the call can be retried.
  `BEYOND_HORIZON` (422, T1503): a shift time or posting date is past the scheduling horizon (the Puerto Rico day plus three calendar months, end of day). Raised by Workforce on create and time changes, and by Marketplace on `POST /postings`.
  `WORKER_BUSY` (409, T1501): the person already has a shift or confirmed time that overlaps the shift. Raised when a worker applies or accepts (Marketplace, via Calendar's check). Nothing is booked.
  `POSITION_ARCHIVED` (422, T1000): the shift's position is archived; existing shifts keep it.
- **Time:** ISO-8601 UTC. **Money:** integer cents. **Rates:** integer cents per hour.
- **Never** return: phone numbers (except `ContactRevealDto` in Core; the boolean `phoneVerified` flag is allowed), email addresses of other users, `addressLine`, raw Stripe objects, internal ids of other services' tables beyond what is listed.

## Scopes
`shifts:read shifts:write staff:read hours:read occupancy:reserve occupancy:read availability:read availability:write imports:write profile:read profile:write search:read postings:read postings:write offers:write offers:read matches:write matches:read ratings:write payments:read payments:write grants:write memberships:read notify:send events:ingest`

---

## Core (`apps/web`)

User-facing flows are Server Actions, not REST. REST exists only for **service-to-service** and webhooks.

| Method & path | Scope | Purpose |
|---|---|---|
| `POST /api/internal/contact-grants` | `grants:write` | Create or revoke a grant. Body `{ restaurantId, workerUserId, reason: 'BOOKING', sourceId, expiresAt? }` or `{ grantId, revoke: true }`. Caller must be Marketplace. |
| `GET /api/internal/memberships/{id}` | `memberships:read` | `{ id, userId, restaurantId, role, status, engagement }` (no contact data). |
| `GET /api/internal/restaurants/{id}/public` | `memberships:read` | Public restaurant fields (used to seed the Marketplace read model). |
| `POST /api/auth/*` | public | Better Auth routes. |
| `POST /api/webhooks/stripe` | webhook | Subscription events (T209). |
| `POST /api/internal/events` | `events:ingest` | Event consumer. |
| `POST /api/internal/outbox/drain`, `/invites/purge` | cron secret | Scheduled routes. |

**Server Actions (not REST), by name:** `createRestaurant`, `updateRestaurant` (incl. `tipPolicy`, `tipNote`, `isListed`), `createInvite`, `revokeInvite`, `acceptInvite`, `hireMember`, `declineMember`, `endMembership`, `revealWorkerPhone`, `startCheckout`, `openBillingPortal`.

`ContactRevealDto = { workerUserId, displayName, phoneE164, revealedAt }` is returned **only** by `revealWorkerPhone`.

---

## Workforce (`apps/workforce`)

```ts
ShiftDto = {
  id, restaurantId, staffId: string|null, userId: string|null, staffName: string|null,
  positionId, positionCode, startAt, endAt, status, source, hourlyRateCents: number|null,
  note: string|null, version: number
}
```
Every Workforce route is restaurant-scoped: a token **without** `tenant` gets 403 `FORBIDDEN_TENANT`. A replayed `Idempotency-Key` response carries the header `Idempotent-Replayed: true`.

| Method & path | Scope | Notes |
|---|---|---|
| `GET /shifts?restaurantId&from&to&staffId?&status?&open?&limit?&cursor?` | `shifts:read` | Shifts overlapping `[from, to)`, keyset-paginated (`ShiftPage`). `open=true` → only gaps (`staffId = null`). |
| `POST /shifts` | `shifts:write` | Body `{ restaurantId, positionId, startAt, endAt, staffId?, source?: 'SCHEDULE'|'GIG', hourlyRateCents?, note? }` → 201 `ShiftDto`. 409 `SHIFT_OVERLAP`/`OCCUPIED`. `GIG` requires `hourlyRateCents`. |
| `GET /shifts/{id}` | `shifts:read` | Another restaurant's shift → 404 `NOT_FOUND` (indistinguishable from missing). |
| `PATCH /shifts/{id}` | `shifts:write` | Body `{ version, startAt?, endAt?, positionId?, note? }`. Stale `version` → 409 `CONFLICT`. |
| `DELETE /shifts/{id}` | `shifts:write` | Soft: sets `CANCELLED`. Releases occupancy. |
| `POST /shifts/{id}/assign` | `shifts:write` | Body `{ version, staffId }` or `{ version, userId }` (gig worker). Reserves occupancy in Calendar, commits, emits `workforce.shift.assigned`. 409 `OCCUPIED`/`SHIFT_OVERLAP`. |
| `POST /shifts/{id}/unassign` | `shifts:write` | Back to open. |
| `POST /shifts/publish` | `shifts:write` | Body `{ restaurantId, from, to }` → publishes all DRAFT shifts starting in range → `{ published: ShiftDto[] }` (`PublishShiftsResult`). |
| `GET /staff?restaurantId&status?` | `staff:read` | `{ items: [{ staffId, userId, displayName, engagement, status }] }` (`StaffList`) |
| `GET/POST /positions?restaurantId&includeArchived?` | `shifts:read/write` | `PositionDto { id, restaurantId, code, name, archived }`. GET hides archived positions unless `includeArchived=true`. POST 409 `CONFLICT` on a duplicate code + name. |
| `PATCH /positions/{id}` | `shifts:write` | Body `{ name?, archived? }` (at least one; `UpdatePositionBody`). Rename (409 `CONFLICT` on a duplicate code + name), archive or restore. Positions are never deleted. Other restaurants' positions → 404. Creating a shift on, or moving a shift onto, an archived position → 422 `POSITION_ARCHIVED`; existing shifts keep it. |
| `GET /hours?restaurantId&from&to&staffId?` | `hours:read` | `{ items: [{ staffId, weekStart, scheduledMinutes }] }`, weeks in the restaurant time zone. |
| `GET/POST /time-off`, `POST /time-off/{id}/decision` | `shifts:*` | `{ decision: 'APPROVED'|'DENIED' }`. GET takes `status?`, and `from?`/`to?` (T1600: requests overlapping the range). Each transition writes `workforce.time_off.{requested,approved,rejected}` (T1604); the reason is never in an event. |
| `POST /time-off/{id}/cancel` | `shifts:read` | T1505. The requester withdraws their own PENDING request (→ `CANCELLED`, emits `workforce.time_off.cancelled`). Anyone else's request → 404; a decided one → 409 `CONFLICT`. |
| `GET/POST /swaps`, `POST /swaps/{id}/decision` | `shifts:*` | Each transition writes `workforce.swap.{requested,approved,rejected}` (T1604); the colleague offered the shift is told when it is requested. |
| `POST /swaps/{id}/cancel` | `shifts:read` | T1505. The person who asked withdraws their own PENDING swap (→ `CANCELLED`, emits `workforce.swap.cancelled`). Anyone else's swap → 404; a decided one → 409 `CONFLICT`. |
| `POST /shifts/{id}/gig`, `DELETE /shifts/{id}/gig` | `shifts:write`, issuer `marketplace` only | T1505, "Publicar como gig". POST flips an open SCHEDULE shift to GIG for a posting; DELETE flips it back when the posting is cancelled. Only Marketplace calls these, so a gig shift always has a posting. Payment and booking rules are unchanged. |
| `POST /api/internal/events`, `/outbox/drain` | event/cron | |
| `POST /shifts/{id}/book` | `shifts:book`, issuer `marketplace` only | T609. `{ userId, displayName }`, Idempotency-Key = match id. Open GIG shifts only; the worker gets a non-ACTIVE `BOOKING` staff ref. 409 `OCCUPIED` / `CONFLICT`. |

---

## Calendar (`apps/calendar`)

| Method & path | Scope | Notes |
|---|---|---|
| `POST /occupancy/reserve` | `occupancy:reserve` | Body `{ userId, startAt, endAt, restaurantId, ttlSeconds?: ≤600, replacesReservationId? }` (moving a staffed shift: the caller's old block for that shift is ignored by the overlap check and released when the new one commits) + `Idempotency-Key` → 201 `{ reservationId, expiresAt }`; **409 `OCCUPIED`** (no detail about what or where). |
| `POST /occupancy/{reservationId}/commit` | `occupancy:reserve` | Body `{ shiftId }` → kind becomes `SHIFT`. |
| `DELETE /occupancy/{reservationId}` | `occupancy:reserve` | Release. Idempotent. |
| `POST /occupancy/check-many` | `occupancy:read` | Body `{ items: [{ userId, startAt, endAt }] }` (≤50) → `[{ userId, free: boolean }]`. Used by Marketplace before ranking. No reasons returned. |
| `POST /imports` | `imports:write` | `multipart/form-data` file field `file` (`.ics`, ≤1 MB). Acting user = token `sub`. → `{ blockCount, rangeStart, rangeEnd }`. 413 / 422 per T402. |
| `DELETE /imports/current` | `imports:write` | Removes the user's imported busy blocks. |
| `GET /availability/me` | `availability:read` | The caller's rules + shares. |
| `PUT /availability/me` | `availability:write` | Body `{ rules: AvailabilityRuleInput[] }` (replaces all). |
| `PUT /availability/shares/{restaurantId}`, `DELETE …` | `availability:write` | Share / unshare with a restaurant. |
| `GET /availability?userId&restaurantId&from&to&freeOnly?` | `availability:read` | Only if shared with that restaurant; `freeOnly` subtracts occupancy. Returns windows `[{ startAt, endAt }]`. |
| `POST /availability/team` | `availability:read` | T1600. Body `{ restaurantId, userIds (1–100), startAt, endAt }`; token tenant must equal `restaurantId`. → `{ people: [{ userId, shared, windows, busy }] }`. Unshared → `shared: false`, empty lists. `busy` = merged SHIFT / live RESERVED / IMPORTED_BUSY time outside this restaurant, no kind or place. |
| `GET /hours/me?weekStart` | `availability:read` | Cross-restaurant scheduled minutes for the caller. |
| `POST /feed-token`, `DELETE /feed-token` | `availability:write` | Returns `{ url }` once. |
| `GET /api/feed/{token}` | **public** | `text/calendar`. 404 if revoked. |
| `POST /api/internal/events`, `/occupancy/expire`, `/outbox/drain` | event/cron | |

```ts
AvailabilityRuleInput =
  | { kind: 'WEEKLY', weekday: 0..6, startMinute: 0..1439, endMinute: 1..1440, timezone? }
  | { kind: 'ONE_OFF', startAt, endAt }
```

---

## Marketplace (`apps/marketplace`)

```ts
WorkerCardDto = {            // what a restaurant sees in search
  userId, firstName, lastInitial, photoUrl, positions, townCodes, ratingAvg, ratingCount,
  phoneVerified: boolean, availability?: { windows }   // only if shared with the asking restaurant
}
PostingDto = {
  id, restaurant: { id, name, slug, townCode, logoUrl, ratingAvg, tipPolicy, tipNote },
  positionCode, startAt, endAt, hourlyRateCents, estimatedPayCents, tipPolicy, tipNote, note, status
}
```
| Method & path | Scope | Notes |
|---|---|---|
| `GET /gigs` | **public** | Public gig board: open postings, filters `townCode, positionCode, from, to, minRateCents`. Returns `PostingDto[]`. No auth; rate-limited by IP. Shows tip policy and hourly rate ("sin propinas"). Never shows street address. |
| `GET /gigs/{postingId}` | **public** | One posting. |
| `GET/PUT /profile/me` | `profile:read/write` | Worker profile and preferences; `discoverable` toggle. |
| `GET/POST/DELETE /blocks` | `profile:write` | |
| `POST /postings` | `postings:write` | Body `{ restaurantId, positionCode, startAt, endAt, hourlyRateCents, tipPolicyOverride?, note? }`. Creates the open GIG shift in Workforce, then the posting. 422 `RATE_BELOW_MINIMUM`. |
| `PATCH /postings/{id}`, `DELETE /postings/{id}` | `postings:write` | Only while `OPEN` and no confirmed match. |
| `GET /postings?restaurantId&status?` | `postings:read` | Owner's own list. |
| `GET /search/workers` | `search:read` | Query `restaurantId, positionCode?, townCode?, from?, to?, minRating?, q?, cursor`. Token must have `tenant = restaurantId` and the caller an owner/manager. Returns `{ items: WorkerCardDto[], nextCursor }`. |
| `GET /workers/{userId}/visibility?restaurantId` | `search:read` | T1104. Token must have `tenant = restaurantId`. `{ visible }`: true when the restaurant has an offer, application or match with the worker, or the worker is discoverable and not blocked either way. Web calls it before serving an uploaded worker photo. |
| `GET /recommendations/gaps/{postingId}` | `search:read` | Ranked workers (mode FILL_GAPS) with `reasons[]`. |
| `GET /recommendations/for-me` | `profile:read` | Ranked postings for the caller (mode PREFERENCES). |
| `POST /postings/from-shift` | `postings:write` | T1505, "Publicar como gig". Body `CreatePostingFromShiftBody` = `{ restaurantId, shiftId, hourlyRateCents, tipPolicyOverride?, note? }`. Posts an open schedule shift as it is, flipping it to GIG in Workforce (`POST /shifts/{id}/gig`). Owner or manager only. A repeat returns the shift's live posting (200); one live posting per shift. |
| `GET /postings/{id}/apply-check` | `offers:write` | T1501. The caller's own check: `{ busy }`, true when they already have an overlapping shift or confirmed time for that posting. Answers a boolean only. |
| `POST /workers/summaries` | `search:read` | T1705 (team profiles). Body `{ restaurantId, userIds (1–200) }`; token tenant must equal `restaurantId`. Web calls it only for an owner (after `requireOwner`) and sends the ACTIVE member ids. Returns `WorkerSummaryDto[]` (with optional schedule preferences on `TeamWorkerSummaryDto`); the bio is shown, never a phone. POST because the list of ids does not fit a query string. |
| `POST /offers` | `offers:write` | Restaurant → worker: `{ postingId, workerUserId, message? }`. Rate = posting rate. |
| `POST /applications` | `offers:write` | Worker → posting: `{ postingId, message? }`. Requires payouts enabled when the posting is paid. |
| `POST /offers/{id}/respond` | `offers:write` | `{ action: 'ACCEPT' | 'DECLINE' }`. Allowed actor depends on `kind` and status. |
| `GET /offers?role=restaurant|worker&status?` | `offers:read` | |
| `GET /matches?role&status?` | `matches:read` | |
| `POST /matches/{id}/complete` | `matches:write` | Restaurant marks the shift as worked; triggers Payments. Body `{ confirmedMinutes?, adjustmentReason? }`. |
| `POST /ratings` | `ratings:write` | `{ matchId, stars, comment? }` |
| `POST /api/internal/events`, `/outbox/drain`, `/offers/expire`, `/postings/expire`, `/matches/retry` | event/cron | T607/T609. `/offers/expire` also expires past postings. |
| `POST /reports` | `profile:write` | |

---

## Payments (`apps/payments`)

| Method & path | Scope | Notes |
|---|---|---|
| `POST /accounts` | `payments:write` | Worker: create (or fetch) Express account → `{ onboardingUrl }`. |
| `GET /accounts/me` | `payments:read` | `{ detailsSubmitted, chargesEnabled, payoutsEnabled }` |
| `POST /payment-methods/setup` | `payments:write` | Restaurant: Stripe SetupIntent → `{ clientSecret }` (test keys only until G6). |
| `GET /payment-methods` | `payments:read` | `{ brand, last4 }` of the default method only. |
| `GET /earnings?from&to` | `payments:read` | Worker's payments `{ items: [{ matchId, restaurantName, payCents, status, paidAt }] }`. |
| `GET /charges?restaurantId` | `payments:read` | Restaurant's charges incl. fee line (0 when disabled). |
| `POST /payments/{matchId}/confirm` | `payments:write` | Restaurant confirms completion: body `{ confirmedMinutes?, adjustmentReason? }`. |
| `POST /payments/{matchId}/dispute` | `payments:write` | Either side, within the dispute window. |
| `GET /pricing/quote?hourlyRateCents&minutes` | `payments:read` | `{ payCents, feeCents, totalChargeCents, feeEnabled }` (pure function of config). |
| `POST /api/webhooks/stripe` | webhook | Platform events. |
| `POST /api/webhooks/stripe-connect` | webhook | Connect events (`account.updated`, …). Separate signing secret. |
| `POST /api/internal/events`, `/payments/auto-confirm`, `/reconcile`, `/outbox/drain` | event/cron | |

## Notifications (`apps/notifications`)
| Method & path | Scope | Notes |
|---|---|---|
| `GET/PUT /preferences/me` | `notify:send`(self) | |
| `POST /push-subscriptions`, `DELETE /push-subscriptions` | self | |
| `GET /deliveries/me?limit&cursor` | `notify:send`(self) | T1822: the caller's past notifications, newest first, one per event (reminders left out), keyset-paginated: `{ items[{id,eventId,template,title,body,url,createdAt,unread}], nextCursor, unreadCount }`. No tenant; never a phone. |
| `POST /deliveries/me/seen` | `notify:send`(self) | T1822: `{ upTo }` moves the caller's read mark forward (never back, never past now). 204. |
| `POST /api/internal/events` | `events:ingest` | Main entry. |
| `GET/POST /api/internal/deliveries/send` | cron | Sends due deliveries (quiet hours, retry with backoff, FAILED after 5 attempts). CRON_SECRET. |
| `POST /api/internal/sms/inbound` | webhook | STOP/START handling from the SMS provider. |
