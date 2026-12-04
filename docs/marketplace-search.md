# Marketplace worker search (T603)

Design for `GET /api/v1/search/workers` (Marketplace) and the owner's "Buscar personal" page (Web). T604 implements
exactly this. Contracts: `SearchWorkersQuery`, `WorkerCardDto` in `packages/contracts/src/api/marketplace.ts`.

## 1. Who may search

- Route: `route(['search:read'], …)` in `apps/marketplace/src/app/api/v1/search/workers/route.ts`.
- The token **must** carry `tenant` and it must equal `query.restaurantId`: call `requireRestaurant(auth, restaurantId)`
  (403 `FORBIDDEN_TENANT` otherwise).
- Owner/manager only. Marketplace cannot see memberships, so this is enforced where tokens are minted: Core's
  `restaurantScopes()` gives `search:read` to OWNER and MANAGER and **never** to STAFF (done in T603, tested in
  `apps/web/src/server/clients/clients.test.ts`). The web page also calls `requireMembership(restaurantId, ['OWNER','MANAGER'])`.
- The acting user (token `sub`) never appears in their own results.

## 2. Who can be found (always applied, before any user filter)

| Rule | SQL |
|---|---|
| Only workers who opted in | `wp.discoverable = true` |
| Blocks honoured both ways (E19) | `NOT EXISTS (SELECT 1 FROM block b WHERE b.user_id = wp.user_id AND b.restaurant_id = $restaurantId)` — one row per (worker, restaurant) whoever blocked |
| Not the caller | `wp.user_id <> $actorUserId` |

## 3. Filters (all optional, AND-ed)

| Query | Meaning | SQL |
|---|---|---|
| `positionCode` | worker lists the position | `wp.positions @> ARRAY[$p]::"PositionCode"[]` (GIN `worker_profile_positions_gin`) |
| `townCode` | worker lists the town | `wp.town_codes @> ARRAY[$t]` (GIN `worker_profile_towns_gin`). A worker with no towns listed is **not** matched by a town filter. |
| `minRating` | rated at least this | `wp.rating_avg >= $minRating` (unrated workers excluded when set) |
| `q` | free text on first name + bio | trimmed, 2–80 chars (shorter → 400 VALIDATION); `%`, `_`, `\` escaped; `(wp.first_name \|\| ' ' \|\| coalesce(wp.bio, '')) ILIKE '%' \|\| $q \|\| '%'` (served by `worker_profile_name_trgm`) |
| `from` + `to` | availability overlap | both or neither (one alone → 400). `to > from`, span ≤ 14 days (400 otherwise). Only workers **who shared availability with this restaurant** and have at least one window overlapping `[from, to)`: `EXISTS (SELECT 1 FROM worker_availability wa, jsonb_array_elements(wa.windows) w WHERE wa.user_id = wp.user_id AND wa.restaurant_id = $restaurantId AND (w->>'startAt')::timestamptz < $to AND (w->>'endAt')::timestamptz > $from)` |

Without `from`/`to`, workers who did not share are still listed, just **without** `availability` (E18).

## 4. Ranking and keyset pagination

Sort key, computed in SQL and **rounded so the cursor compares exactly**:

1. `shared` — `1` if the worker shares availability with this restaurant (row in `worker_availability` for
   `(user, restaurant)`), else `0`.
2. `rank` — `round((coalesce(wp.rating_avg, 3.5) * wp.rating_count + 3.5 * 5) / (wp.rating_count + 5), 4)`
   (Bayesian average with 5 virtual ratings of 3.5, same prior as `@mesero/matching`).
3. `user_id` ascending (tie-break, unique).

When `q` is present, `rank` is replaced by `round(similarity(first_name || ' ' || coalesce(bio,''), $q)::numeric, 4)`
(pg_trgm, schema-qualified `public.similarity`) and `shared` is still the first key.

`ORDER BY shared DESC, rank DESC, user_id ASC LIMIT 21` (page size **20**; the 21st row only tells whether there is a
next page).

Cursor = base64url of JSON `{ "v": 1, "s": shared, "r": "<rank as text>", "u": "<user_id>", "f": "<filter hash>" }`
where `f` = first 16 hex chars of sha256 over the canonical JSON of the filters (restaurantId, positionCode, townCode,
minRating, q, from, to). Next page: `WHERE (shared, rank, user_id) < … ` written out as
`shared < $s OR (shared = $s AND (rank < $r::numeric OR (rank = $r::numeric AND user_id > $u)))`.
A cursor that does not decode, has the wrong version, or whose `f` differs from the current filters → 400
`VALIDATION` (field `cursor`). Cursors are not secret and not signed: tampering only moves the page.

Response: `{ items: WorkerCardDto[], nextCursor: string | null }`.

## 5. The DTO (privacy)

- Built only with `toWorkerCard(row, windows?)` from `apps/marketplace/src/domain/profile/profile.ts` (explicit
  field picking: first name, last initial, photo, positions, towns, rating, `phoneVerified` flag). Never a phone,
  email, surname, bio, rate minimum, hours cap or preferences.
- `availability` is passed **only** when the worker shares with the asking restaurant: the windows that overlap
  `[from, to)` when given, else those overlapping the next 14 days from now, sorted by start, at most 50.
- E6/E18/E19 tests (T604): a non-shared worker has no `availability` key; a blocked pair (either `blocked_by`) is
  absent; a non-discoverable worker is absent; no key matches `/phone(?!Verified)|email|surname|lastName/i`.

## 6. Rate limits and logging

- `enforceRateLimit(prisma, userKey('search', actor.userId, restaurantId), 30, 60)` before the query
  (30 searches per minute per user per restaurant) → 429 `RATE_LIMITED` with `Retry-After`. Implemented in
  `apps/marketplace/src/lib/rate-limit.ts` (Postgres fixed window, shared by all instances).
- The public gig board (T607) uses the same limiter with `ipKey('gigs', ip)` and `GIGS_RATE_LIMIT_PER_IP_MINUTE`.
- Log only counts and timings; never `q`, never result ids.

## 7. Web page (T604)

`apps/web/src/app/(dashboard)/find-staff/[restaurantId]/page.tsx`: Server Component, `requireMembership(restaurantId,
['OWNER','MANAGER'])` (404 otherwise), filters as a GET form (position, town, min rating, text, date + start/end
time in the restaurant zone converted to `from`/`to`), result cards with name + initial, positions, towns, rating,
"Teléfono verificado" badge, and availability windows when present; "Ver más" link carries `cursor`. No contact
data, ever. All text from `packages/ui/src/i18n/es-PR.ts`.
