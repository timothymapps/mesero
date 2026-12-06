# Architecture

Mesero is six Next.js services in one repository, plus shared packages. Each service owns one Postgres schema and
one database role. Services talk to each other over HTTP with short-lived service tokens, and asynchronously
through a transactional outbox and an event bus. The browser talks only to `apps/web`, except for a few public
endpoints (see [Request flow](#request-flow)).

## Services

| Service | Port | Schema (role) | Owns |
|---|---|---|---|
| web (Core) | 3000 | `core` (`svc_core`) | Users, sign-in, restaurants, memberships, invites, contact grants, billing. |
| workforce | 3002 | `workforce` (`svc_workforce`) | Positions, shifts, assignments, swaps, time off. |
| calendar | 3003 | `calendar` (`svc_calendar`) | Availability, ICS import and feed, occupancy reservations. |
| marketplace | 3004 | `marketplace` (`svc_marketplace`) | Worker profiles, postings, the gig board, offers, matches, ratings. |
| payments | 3005 | `payments` (`svc_payments`) | Stripe Connect accounts, restaurant charges, payouts, ledger. |
| notifications | 3006 | `notifications` (`svc_notifications`) | Web push, SMS, email, preferences, delivery log. |

Shared packages hold no database access of their own: `contracts` (Zod schemas for API and event shapes), `env`
(validated configuration), `events` (outbox, bus, consumer), `service-auth` (ES256 service tokens), `matching`,
`pricing`, `ui`, `scheduler-ui`, `observability`, and `deploy-config`.

Each service has its own README under `apps/<service>/README.md` with its routes and events.

## Diagrams

### Target architecture

Target architecture from the planning docs. It shows Core, Workforce, Calendar and Notifications. Marketplace and
Payments are built now and follow the same rules, but this diagram does not show them (Marketplace consumes
`calendar.availability.updated`, `core.restaurant.updated` and the payments events; see its README).

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        Owner["Owner / manager (browser, PWA)"]
        Staff["Employee (browser, PWA)"]
    end

    subgraph Core["apps/web — Core and backend-for-frontend (Vercel project 1)"]
        direction TB
        UI["Server Components and Server Actions"]
        Authn["Better Auth — database sessions"]
        Ident["Identity: users, verified phone, Google account"]
        Hire["Membership and hiring state machine<br/>invites, roles, seat limits"]
        Bill["Billing: Stripe checkout, webhooks,<br/>entitlements"]
        Tok["Mints short-lived internal service JWTs"]
    end

    subgraph WF["apps/workforce (Vercel project 2)"]
        direction TB
        WFapi["REST API v1"]
        WFdom["Shifts, positions, time off, swaps,<br/>conflict rules"]
        WFout["Transactional outbox"]
    end

    subgraph CAL["apps/calendar (Vercel project 3)"]
        direction TB
        CALapi["REST API v1"]
        CALproj["Event projections, ICS feeds"]
        CALimp["Calendar import: ICS upload,<br/>free/busy blocks only"]
        CALg["Google Calendar sync (later, separate OAuth)"]
    end

    subgraph NOTI["apps/notifications"]
        direction TB
        NOTrx["Event consumer"]
        NOTout["Web Push, SMS, email"]
    end

    subgraph Pkg["packages (no database access)"]
        direction TB
        Contracts["contracts: Zod schemas and event types"]
        SvcAuth["service-auth: sign and verify service JWTs"]
        UIpkg["ui, eslint, tsconfig"]
    end

    subgraph IdP["Sign-in methods"]
        Google["Google OAuth"]
        SMS["Phone OTP via SMS provider"]
    end

    subgraph Data["State lives here, never in the servers"]
        direction TB
        PgCore[("Postgres schema: core")]
        PgWF[("Postgres schema: workforce")]
        PgCAL[("Postgres schema: calendar")]
        Bus[["Durable queue / EventBus"]]
    end

    Stripe["Stripe"]
    GCal["Google Calendar API"]

    Owner --> UI
    Staff --> UI
    Authn <--> Google
    Authn <--> SMS
    UI --> Ident
    UI --> Hire
    UI --> Bill
    Ident --> PgCore
    Hire --> PgCore
    Bill --> PgCore
    Bill <--> Stripe
    UI --> Tok
    Tok -- "REST + service JWT (aud, tenant, scopes)" --> WFapi
    Tok -- "REST + service JWT" --> CALapi
    WFapi --> WFdom
    WFdom --> PgWF
    WFdom --> WFout
    WFout -- "shift.published, shift.changed, shift.cancelled" --> Bus
    Hire -- "membership.activated / ended" --> Bus
    Bus --> CALproj
    Bus --> NOTrx
    Bus -- "membership events keep StaffRef current" --> WFdom
    CALproj --> PgCAL
    CALapi --> CALproj
    CALg <--> GCal
    CALproj -. "ICS feed URL" .-> Staff
    Staff -- "upload calendar" --> CALimp
    CALimp --> CALproj
    CALapi -- "calendar.availability.updated (to Marketplace)" --> Bus
    NOTrx --> NOTout
    NOTout -. "push / SMS" .-> Staff
    Contracts -.-> Core
    Contracts -.-> WF
    Contracts -.-> CAL
    SvcAuth -.-> Core
    SvcAuth -.-> WF
    SvcAuth -.-> CAL
```

### Hiring states and phone visibility

Membership states from `apps/web/src/server/hiring/machine.ts`. Invite expiry is a state of the `Invite` record
(`InviteStatus`), not of the membership, so it is not shown here. A phone number is revealed only by the owner
with a live contact grant. See [Privacy rule for phone numbers](#privacy-rule-for-phone-numbers).

```mermaid
stateDiagram-v2
    [*] --> INVITED: owner invites by SMS or email
    [*] --> PENDING: person enters a restaurant invite key
    INVITED --> PENDING: invitee signs in and accepts
    PENDING --> ACTIVE: owner hires
    PENDING --> REJECTED: owner declines
    ACTIVE --> ENDED: owner ends the membership
    ENDED --> ACTIVE: rehired
    REJECTED --> [*]
    note right of ACTIVE
        Phone visible to the owner
        only with a live contact grant
        Every view is logged
    end note
    note right of ENDED
        Phone hidden again
    end note
```

## Request flow

A typical owner or worker request:

1. The browser calls `apps/web` (a server action or a page). Better Auth checks the session cookie.
2. If the work belongs to another service, web signs a short-lived ES256 service token with its
   `SERVICE_JWT_PRIVATE_KEY`. The token names the issuer, the audience (the target service), the user (`sub`), the
   restaurant (`tenant`) and the scopes. It lives 90 seconds by default, with a 120-second hard maximum.
3. Web calls the target service over HTTP, for example `WORKFORCE_URL/api/v1/shifts`, with
   `authorization: Bearer <token>`.
4. The target service's route is wrapped with `withServiceAuth`. It checks the signature against
   `SERVICE_PUBLIC_KEYS`, the algorithm (ES256 only), the audience, the expiry, the scopes, and the tenant
   (`assertTenant`). It then runs its own business logic against its own schema.

Services also call each other the same way. Examples: web calls workforce and the marketplace gig API;
workforce calls calendar for availability and occupancy; marketplace calls workforce and calendar.

Every posting is backed by one Workforce shift (`posting.shift_id`), and booking puts the worker on that shift. A
posting made at `/offers` creates a new GIG shift. "Publicar como gig" on an open schedule shift (T1505,
`POST /api/v1/postings/from-shift`) creates no new shift: Workforce turns that shift into a GIG shift
(`POST /api/v1/shifts/{id}/gig`, Marketplace tokens only). Cancelling the posting turns it back into an open schedule
shift (`DELETE` on the same path) and does not cancel it. A shift has at most one live (OPEN or FILLED) posting.

Some endpoints are public or called by outsiders:

- Public gig board: `GET /api/v1/gigs` on marketplace, no auth, rate-limited per IP.
- ICS feed: `GET /api/feed/[token]` on calendar. The token is the credential; errors are uniform.
- Webhooks: Stripe calls `/api/webhooks/stripe` on web and on payments, and `/api/webhooks/stripe-connect` on
  payments. Twilio calls `/api/internal/sms/inbound` on notifications. Check each webhook route for how it verifies the provider signature.
- Scheduled jobs call `/api/internal/*` routes with `Authorization: Bearer $CRON_SECRET`.

## Events, outbox and the bus

Services communicate asynchronously with events. Event types are named `<service>.<aggregate>.<verb>`, for example
`workforce.shift.assigned` or `core.membership.activated`. Payloads are Zod schemas in `packages/contracts`
(`events`).

Publishing:

1. A producer writes its business change and an outbox row (`outbox_event`) in the same database transaction.
2. A scheduled drain route (`/api/internal/outbox/drain`) publishes committed rows in insertion order. Only one
   drain runs per schema at a time, using an advisory lock. A failed publish holds back later events for the same
   aggregate.
3. The bus is QStash in deployed environments (`EVENT_BUS=qstash`). Locally, `EVENT_BUS=memory` uses an in-process
   bus, which does not deliver across separate app processes.

Consuming:

1. QStash posts each event to the consumer's `/api/internal/events` route. The route verifies the
   `upstash-signature` against the current and next signing keys and fails closed.
2. `consumeOnce` (in `packages/events`) runs the handler and writes a `processed_event` marker in one transaction.
   A repeated event id is skipped, and so is an event whose `aggregateVersion` is not newer than the one already
   applied.

Delivery is at least once. Every consumer must be idempotent. Event producers and consumers are listed in each
service's README.

Time-off and swap requests (T1604) emit `workforce.time_off.{requested,approved,rejected,cancelled}` and
`workforce.swap.{requested,approved,rejected,cancelled}`, one event per transition, in the same transaction as the
change. Only Notifications consumes them. Their payloads carry ids, people and shift or request times, never the
time-off reason. `aggregateVersion` is 1 when requested and 2 once decided or cancelled. Exception (T1607):
`workforce.swap.approved` is written in its own transaction after the reassign saga's Calendar commit succeeds.

Who is told (T1605): Notifications keeps `restaurant_owner`, the active OWNER and MANAGER members of each restaurant
(`role` column; fed by `core.membership.activated/ended` with role OWNER or MANAGER). A `requested` notice goes to every
active owner and manager except the requester; `payments.charge.failed` goes to owners only. A membership re-activated
as staff deactivates its manager row. Core has no role-change event: a role changes only through a new invite and
activation, so the next `activated` carries the new role. A manager cannot decide their own request (Workforce answers
403 `SELF_DECISION`).

## Calendar holds for draft shifts (T1604 decision)

Calendar holds the person's time for a shift that has a person, even while it is a `DRAFT`. An unassigned draft
holds nothing. The decision is to keep this behaviour.

Why:

- **No double booking while planning.** The owner can staff a week before publishing it. Without a hold, a worker
  could be booked elsewhere (a gig, another restaurant) for the same hours and the publish would fail later.
- **The hold is invisible to staff.** A draft is not shown to its person (T1504). Other restaurants see only
  "ocupado" in the availability read model: no restaurant name, shift label or status.
- **The hold ends with the draft.** Cancelling a draft (or unassigning it) releases the block.
- **It is already how Calendar works.** The Workforce assign saga reserves and commits the block when a person is
  put on a shift, whatever the status. The `workforce.shift.*` consumer (`apps/calendar/src/server/events/consumer.ts`)
  ignores `status`, so the reconciliation path behaves the same way.

Pinned by `apps/calendar/src/server/events/consumer.test.ts` ("a draft with a person holds that time…",
"a cancelled draft releases its hold").

Problems found, reported and not changed (each needs a decision):

1. **Draft clashes reach the person (resolved, T1606).** An overlap with another restaurant's shift still emits
   `calendar.occupancy.conflict` for a draft: the owner decided the person should know. The event now carries the
   optional `shiftId`, `restaurantId` and `status` of the shift that clashed (Calendar takes them from the triggering
   `workforce.shift.*` event, since it stores no status). Events from before T1606 lack them and keep the generic
   "Conflicto de horario" message. For a DRAFT, Notifications tells the person "Hay un turno pendiente de publicar el
   … en tu restaurante que choca con otro compromiso tuyo. El restaurante lo revisará." (no restaurant name, since
   Notifications keeps none; never the other commitment's place). It tells the restaurant's owners and managers "El turno
   pendiente del … choca con otro compromiso de un miembro del equipo.", recipients from the `restaurant_owner`
   read model (`recipientsOf` in `apps/notifications/src/domain/notify.ts`, the one recipient helper, T1605),
   leaving out the clashing person. Published shifts keep the generic message. Pinned by the Calendar
   consumer test "a draft overlapping another restaurant shift…" and the Notifications template tests
   "a draft conflict…".
2. **A reverted swap approval leaves its event.** Resolved in T1607. The approve path now writes
   `workforce.swap.approved` only after the saga succeeded: the shift move transaction marks the swap APPROVED with
   `decided_at` still empty (a claim that blocks a second decision or a cancel), and a second transaction, run by
   `reassignShift`'s `afterCommit` hook only once the Calendar commit returned, sets `decided_at` and enqueues the
   approved event together. If the commit fails, the revert puts the swap back to PENDING and no decision event exists,
   so the requester hears nothing until a later decision (still version 2). Pinned by
   `apps/workforce/src/server/requests/requests.test.ts` ("T1607: …"). Residual: a crash between the Calendar commit
   and that second transaction leaves the swap APPROVED with an empty `decided_at` and no announcement (a missed
   message, never a false one).

   The shift events of the same saga had the same problem: on a revert the colleague had already been queued
   `workforce.shift.assigned` ("Tienes un turno nuevo") and the restored holder then got "Tu turno cambió". Also
   resolved in T1607, without delaying any shift event (Calendar rebuilds occupancy from them). The shared
   compensation (`revert` for create, update, assign and gig booking, and the `reassignShift` rollback) marks its
   `workforce.shift.changed` with `reverted: true` and names the person who held the shift in between as
   `previousUserId`. For such an event Notifications tells only that person "Ya no tienes el turno del …: no se pudo
   completar el cambio." (`shift.reverted`, urgent) and tells the restored holder nothing; a draft tells nobody.
   Events without `reverted` behave as before. Pinned by `apps/notifications/src/domain/templates.test.ts`
   ("a reverted reassign (T1607)") and the revert tests in `apps/workforce/src/server/shifts/service.test.ts`.

## Data ownership

- One Postgres database, one schema per service, one role per service. The roles are created by the SQL in
  [infra/sql](../infra/sql) and never through the Neon console, because console-created roles get broad read access.
- A service's Prisma client and migrations run as its own role, so it owns its tables. Each app sets
  `?schema=<service>` on its URLs.
- No cross-schema foreign keys and no shared Prisma client. A service that needs another service's data keeps its
  own copy, updated by events, or calls the owning service.
- Core is the only service that knows who a person is. Other services store opaque user and restaurant IDs.
- Local development uses the same layout. [infra/README.md](../infra/README.md) has the commands.

## Privacy rule for phone numbers

Phone numbers are private. A worker's phone is visible to a restaurant only through one path:

- The viewer must be the `ACTIVE` `OWNER` of that restaurant.
- The restaurant must hold an unrevoked, unexpired `ContactGrant` for the worker. A `HIRE` grant also needs the
  source membership to still be `ACTIVE`. A `BOOKING` grant is created when a marketplace match is confirmed.
- The check runs on the server in `revealPhone` (`apps/web/src/server/authz/core.ts`). Each reveal writes a
  `ContactAccessLog` row. A failed check returns "not found" without saying why.

Response schemas in `packages/contracts` must not contain a phone field, except the reveal response. A test
enforces this. Notifications keeps one sanctioned copy of a verified phone number (`SmsContact`), set from
`core.user.phone_verified` and used only to send SMS.

## Payments

Payments moves money for gig shifts through Stripe Connect, in test mode only until the human go-live gate (G6).
The restaurant is charged for a confirmed shift, the worker is paid out, and every movement is recorded in a
ledger. Tips are handled outside the app. The platform fee code exists but is off (`PLATFORM_FEE_ENABLED=false`).

See [docs/payments.md](payments.md) for the Stripe objects, money rules, lifecycle, webhooks and open decisions.

## Deployment

Six Vercel projects, one per app, all built from this repository. Migrations run in a release job, not in the
Vercel build, one service at a time. Because deploys are independent, every migration must work with the code
that is already live. See [docs/deploy.md](deploy.md) for projects, schedules, rate limits and webhook setup, and
[docs/env.md](env.md) for variables per project.

## Security

The security review (T901) covers authorization on every route, phone exposure, webhooks and internal endpoints,
rate limits, CSP and headers, secrets, and a dependency audit. Open items are listed there. See
[docs/security-review.md](security-review.md).
