# Payments design (`apps/payments`)

Status: design for M8 (T801). Implementation: T802 (worker onboarding), T803 (charge, ledger, payout), T804 (UI),
T805 (disputes, refunds, reconciliation). Schema: `docs/plan/schemas.md` §5 plus the additions listed at the end.

**Stripe test mode only until G6.** A live key (`sk_live_` / `rk_live_`) is refused at startup by `packages/env`
and again by `stripeClient()` unless `STRIPE_LIVE_MODE_ALLOWED=true`, which only the human G6 step may set.

## 1. Scope

In scope: a restaurant pays a gig worker for one completed shift, at the hourly rate frozen on the offer, for the
minutes the restaurant confirms. The platform collects from the restaurant and pays the worker out.

Out of scope:
- **Tips.** Handled outside the app; restaurants show a public tip policy and a note. Nothing here charges,
  holds, or reports tips.
- **Permanent staff payroll.** Only gig matches (`marketplace.match.completed`) create payments.
- **The platform fee**, while `PLATFORM_FEE_ENABLED=false` (the default): `feeCents` is 0 and no fee line is
  shown anywhere. The code path exists so the switch can be turned on later without a migration.
- **Background checks, subscriptions.** Not part of this service.

## 2. Decisions (T800 defaults, pending the human review)

These are the plan's proposed defaults, adopted on 2026-12-04 so M8 can proceed in test mode. **T800 (counsel
review, Stripe Connect enablement, merchant of record) must confirm or change them before G6.**

| Decision | Default adopted |
|---|---|
| Failed restaurant charge | The worker **is still paid** by the platform. The restaurant is **suspended from posting** until it settles. |
| Stripe processing fees while the platform fee is off | **The platform** bears them (`STRIPE_FEES`). |
| Merchant of record | The platform (separate charges and transfers). |
| Worker classification, tipped-wage rules, payout terms | Not decided here: T800 / G5. |
| Pago automático (T1105, owner decision 2026-12-04) | Off by default. The OWNER may turn it on for all workers or chosen workers (a saved card is required). It applies only to matches completed after it is on. |

## 3. Stripe objects

| Party | Stripe object | Created by | Idempotency key |
|---|---|---|---|
| Worker | Express connected account (`transfers` capability) | T802, on first visit to `/me/payouts` | `mesero:account:<userId>` |
| Worker | Account link (onboarding) | T802, each visit | none (read-only link, short-lived) |
| Restaurant | Customer | T804 flow, on first setup | `mesero:customer:<restaurantId>` |
| Restaurant | SetupIntent (`usage: off_session`, cards) | T804, each visit to the card form | `mesero:setup_intent:<restaurantId>:<random>` (a new intent per visit) |
| Payment | PaymentIntent (`off_session: true, confirm: true`, `transfer_group: <paymentId>`) | T803, at confirmation | `mesero:charge:<paymentId>[:<attempt>]` |
| Payment | Transfer to the worker (`transfer_group`, `source_transaction` when the charge succeeded) | T803 | `mesero:transfer:<paymentId>[:<transferAttempt>]` |
| Payment | Refund | T805, admin only | `mesero:refund:<paymentId>` |

Rules:
- **Every Stripe write carries an idempotency key** from `stripeIdempotencyKey()` (`src/lib/stripe.ts`). The
  subject is our own id, never user input. `attempt` changes only for a deliberate new try (the restaurant fixed
  its card), never on a network retry.
- **No card data touches our servers.** The browser talks to Stripe Elements with the publishable key; we store
  only Stripe ids (`stripeCustomerId`, `defaultPaymentMethodId`, `stripeAccountId`).
- Separate charges and transfers: the charge lands on the platform; the transfer moves `payCents` to the worker.
  With `source_transaction`, the transfer waits for the charge's funds to be available.

## 4. Money

- **Pay:** `payCents = round_half_up(hourlyRateCents × confirmedMinutes ÷ 60)` — `payForMinutes()` in
  `packages/pricing`, integer arithmetic (BigInt), never floats.
- **Fee:** `quote()` in `packages/pricing`: `max(minCents, round_half_up(payCents × bps ÷ 10000))`, capped at
  `maxCents` when that is > 0; **0 when the fee is disabled or pay is 0**.
- **Charge:** `totalChargeCents = payCents + feeCents`.
- **Hours:** `confirmedMinutes` defaults to `scheduledMinutes`. A different value must be within
  `PAY_HOURS_ADJUST_MAX_MINUTES` of scheduled and come with an `adjustmentReason` (the contract requires it).
- The hourly rate is **frozen** when the offer is made (Marketplace) and copied onto the Payment. A later change
  to the posting never changes what is owed.

## 5. Lifecycle

### 5.1 Payment status (`PaymentStatus`)

| # | From | To | Trigger | Guard / notes |
|---|---|---|---|---|
| P1 | — | `PENDING` | `marketplace.match.completed` consumed | One Payment per match (`match_id` unique). Rate and scheduled minutes copied; `autoConfirmAt = shift end + PAY_AUTO_CONFIRM_HOURS`. Duplicate or stale events change nothing (`consumeOnce`). |
| P2 | `PENDING` | `PENDING` (confirmed) | Restaurant `POST /payments/{matchId}/confirm`, or the auto-confirm cron at `autoConfirmAt` | Owner/manager of that restaurant only. Not while disputed (`disputedAt` set). Sets `confirmedMinutes`, amounts, `confirmedAt`; ledger posting L1. Confirming twice is a no-op returning the same result. |
| P3 | `PENDING` (confirmed) | `CANCELLED` | Confirmation with `confirmedMinutes = 0` | Nothing to charge; no ledger entries; no Stripe call. |
| P4 | `PENDING` (confirmed) | `SUCCEEDED` | `payment_intent.succeeded` (or the synchronous confirm result) | Ledger L2, then L3 when the balance transaction is known. Emits `payments.charge.succeeded`. Starts the transfer (T1). |
| P5 | `PENDING` (confirmed) | `REQUIRES_ACTION` | PaymentIntent `requires_action` (off-session authentication needed) | The restaurant is asked to complete it on-session. After 24 h without completion it is treated as P6. |
| P6 | `PENDING` (confirmed) / `REQUIRES_ACTION` | `FAILED` | `payment_intent.payment_failed`, or P5 timing out | `failureCode` stored (Stripe's decline code only). Emits `payments.charge.failed` → Marketplace suspends the restaurant's posting. **Default policy: the worker is still paid** (T1 from platform funds). |
| P7 | `REQUIRES_ACTION` | `SUCCEEDED` | `payment_intent.succeeded` | As P4. |
| P8 | `FAILED` | `SUCCEEDED` | A new attempt (`attempt + 1`) after the restaurant updates its payment method | Ledger L2 settles the open receivable. Emits `payments.charge.succeeded` → Marketplace lifts the suspension when no other payment of the restaurant is `FAILED`. |
| P8a | `FAILED` | `PENDING` (attempt + 1) | A SetupIntent for the restaurant succeeds (webhook `setup_intent.succeeded`, or the browser's `POST /payment-methods/confirm`, both re-read from Stripe) | Every FAILED payment of that restaurant under 5 attempts is charged again with `mesero:charge:<id>:<attempt>`. The worker is not paid again (transfer already made). |
| P9 | `FAILED` | `FAILED` (written off, `writtenOffAt`) | Admin write-off (`payments:admin`) | Ledger L6. Status stays `FAILED`; no more retries; the posting hold stays (there is no hold-lift action yet). |
| P10 | `SUCCEEDED` | `REFUNDED` | Admin refund (T805) → `charge.refunded` | Full refunds only in M8. Ledger L5. The worker's transfer is **not** reversed (the platform absorbs it). |

Auto-confirm skips a proposal outside `PAY_HOURS_ADJUST_MAX_MINUTES`: a person (or an admin) must confirm it.

Not transitions: `SUCCEEDED`, `CANCELLED` and `REFUNDED` are final for the charge. Webhooks that would move a
payment backwards (an old `payment_failed` after `succeeded`) are ignored and logged with the event id.

### 5.2 Transfer to the worker (tracked by `stripeTransferId`)

| # | From | To | Trigger | Guard / notes |
|---|---|---|---|---|
| T1 | none | requested | P4/P7/P8 (charge succeeded) or P6 (failed-charge policy) | Only when the worker's `ConnectedAccount.payoutsEnabled`. With a succeeded charge: `source_transaction = charge`. After P6: from the platform balance. |
| T2 | requested | created | Transfer API returns / `transfer.created` | `stripeTransferId` set; ledger L4; emits `payments.payout.created`. |
| T3 | none | held | Worker cannot receive transfers yet | `WORKER_PAYABLE` stays open. The reconciliation cron retries daily; the worker sees "Completa tu configuración de pagos". Marketplace (T609) already refuses paid gigs to workers without payouts enabled, so this is rare. |
| T4 | requested | failed | Transfer API error | **Outage** (connection error, 5xx, rate limit, idempotency conflict, auth/permission, anything unknown): retried by reconciliation with the **same** idempotency key, so a transfer Stripe may already have made is never made twice. **Rejection** (`StripeInvalidRequestError` / `StripeCardError`, e.g. `balance_insufficient` when the platform has no available funds after P6): Stripe stores the error under the key for 24 h and would replay it, so `transferAttempt` is bumped and the next try (reconcile, or the re-charge P8/P8a) sends `mesero:transfer:<id>:<attempt>`; a rejected key never created a transfer, so this cannot pay twice. Attempt 0 keeps the original key. Only Stripe's error code is logged (no account id, no amount). After `PAY_TRANSFER_ALERT_ATTEMPTS` rejections (default 3) `payments.alert.raised` `TRANSFER_REJECTED` is emitted once. The worker keeps seeing "En proceso" (T1303). |

### 5.3 Disputes (T805)

| # | From | To | Trigger | Guard / notes |
|---|---|---|---|---|
| D1 | not disputed | disputed (`disputedAt`, `disputedBy`, `disputeReason`) | The worker, or the restaurant (tenant + `payments:write`): `POST /payments/{matchId}/dispute { reason }` | Within `PAY_DISPUTE_WINDOW_HOURS` after the shift end; not on `CANCELLED`/`REFUNDED`. Raises `DISPUTE_OPENED`. Before confirmation it stops auto-confirm and the restaurant's confirm (409). |
| D2 | disputed, not confirmed | resolved → P2/P3 | Admin `POST /admin/payments/{matchId}/resolve { confirmedMinutes, reason }` | `payments:admin`. Any 0–1440 minutes (the owner's adjustment window does not apply), reason required. Then confirmed and charged. |
| D3 | disputed, already confirmed | resolved (closed) | Admin resolve `{ reason }` | Records the closure only. A money correction after confirmation is manual in M8 (Stripe Dashboard + a note). |

Admin actions (`payments:admin`): resolve, and write-off (`POST /admin/payments/{matchId}/write-off`, P9). **No issuer
mints `payments:admin` yet**: a platform-admin role in Core is a follow-up. Refunds are made in the Stripe
Dashboard (test mode) and applied by the `charge.refunded` webhook (P10), so "refunds by admin action only" holds.

A card dispute (chargeback, `charge.dispute.created`) raises `CHARGEBACK` for manual handling.

### 5.3a Pago automático (T1105)

- **P1** (`createFromMatch`) records `autoPaid` from `auto_pay_setting` / `auto_pay_worker` at that moment; it is
  never recomputed, so changing the setting leaves existing payments alone.
- After the `match.completed` consumer transaction commits, an auto-paid payment that is still PENDING, unconfirmed
  and not disputed goes through **P2** with the proposed minutes and is charged at once by `confirmAndCharge` — the
  same function behind "Confirmar horas" and auto-confirm. Hours outside the allowed adjustment (VALIDATION) or a
  concurrent change (CONFLICT) leave it PENDING for the owner; any other error answers 500 so QStash redelivers, and
  the idempotency key `mesero:charge:<id>:<attempt>` keeps a retry from charging twice.
- A declined card or a missing card takes the normal FAILED path (§2: the worker is still paid; the restaurant is
  held). Notifications then tells every active OWNER of the restaurant (T1106, `payments.charge.failed` with
  `autoPaid: true`): "No pudimos cobrar el pago automático de $16.00 (turno del viernes, 4 de diciembre). Revisa tu
  tarjeta en Pagos.", linking to `/payments/<restaurantId>`. A charge that was not automatic gets the same message
  without "el pago automático". Recipients come from Notifications' `restaurant_owner` table, fed by
  `core.membership.activated/ended` with `role: OWNER`; the message names no worker, phone or card.
- Disputes are unchanged (§5.3): the window is measured from the shift's end (`shiftEndAt`), so an auto-paid
  payment can still be disputed by either side within it; a dispute records and alerts, it moves no money.
- The owner's worker checklist is built from the restaurant's last 200 charges and matches.

### 5.4 Alerts

`payments.alert.raised { kind, paymentId, matchId }` (ids only) goes to the outbox and the log:
`DISPUTE_OPENED`, `CHARGEBACK`, `AMOUNT_MISMATCH` (reconcile: Stripe's intent amount ≠ ours) and `LEDGER_MISMATCH`
(reconcile: a payment's ledger ≠ what its state requires, `expectedBalances()`, for payments confirmed in the last
30 days), `TRANSFER_REJECTED` (Stripe rejected the worker's transfer `PAY_TRANSFER_ALERT_ATTEMPTS` times, T4). It
has no consumer yet; an ops channel subscribes later (G3/G4).

## 6. Ledger

Accounts, from the platform's point of view: `RESTAURANT_RECEIVABLE` (asset: the restaurant owes us),
`PLATFORM_CASH` (asset: our Stripe balance), `WORKER_PAYABLE` (liability: we owe the worker), `PLATFORM_FEE`
(revenue), `STRIPE_FEES` (expense), `PLATFORM_LOSS` (expense: write-offs and absorbed refunds).

Every posting is a set of lines for **one** payment that balances on its own (`post()` in
`src/domain/ledger/ledger.ts`). The database enforces it as well: a line is a non-negative debit **or** credit
(CHECK), and a deferred constraint trigger refuses to commit any transaction that leaves a payment's debits ≠
credits. So **every payment's ledger balances to zero at all times** (Gate M8).

| Posting | When | Lines |
|---|---|---|
| L1 Accrue | P2 (confirmed, minutes > 0) | Dr `RESTAURANT_RECEIVABLE` total · Cr `WORKER_PAYABLE` pay · Cr `PLATFORM_FEE` fee |
| L2 Collect | P4 / P7 / P8 | Dr `PLATFORM_CASH` total · Cr `RESTAURANT_RECEIVABLE` total |
| L3 Stripe fee | Balance transaction known after L2 | Dr `STRIPE_FEES` stripeFee · Cr `PLATFORM_CASH` stripeFee |
| L4 Pay out | T2 | Dr `WORKER_PAYABLE` pay · Cr `PLATFORM_CASH` pay |
| L5 Refund | P10 | Dr `PLATFORM_FEE` fee · Dr `PLATFORM_LOSS` pay · Cr `PLATFORM_CASH` total |
| L6 Write-off | P9 | Dr `PLATFORM_LOSS` total · Cr `RESTAURANT_RECEIVABLE` total |

Worked example, fee off, $18.00/h × 300 min: pay 9000, fee 0, total 9000, Stripe fee 291 (illustrative).
After L1, L2, L3, L4: `RESTAURANT_RECEIVABLE` 0, `WORKER_PAYABLE` 0, `PLATFORM_CASH` −291 (the platform paid the
processing fee, per the default), `STRIPE_FEES` +291. Debits = credits throughout.

Failed charge (default policy): L1, then L4 (worker paid from platform cash). `RESTAURANT_RECEIVABLE` stays at
+9000 until L2 (the restaurant settles, P8) or L6 (written off, P9).

## 7. Webhooks, ordering and idempotency

- Two endpoints, each with its own signing secret, verified on the **raw body** with Stripe's library:
  `POST /api/webhooks/stripe` (platform: `payment_intent.*`, `charge.refunded`, `transfer.*`) and
  `POST /api/webhooks/stripe-connect` (`account.updated`). A bad signature is 400 and changes nothing.
- **Dedupe:** a Stripe event id already in `stripe_event` is skipped. Connect events record the id in the same
  transaction as their effect. Platform events record it right **after** the effect, because the effect spans
  several guarded transactions (charge state, ledger, transfer); a crash in between only means the redelivery
  re-runs steps that are already no-ops.
- **Adoption after a crash:** if our process died between creating a PaymentIntent and storing its id, the webhook
  finds the payment through `metadata.paymentId`, but only a payment that has no intent yet.
- **Ordering:** handlers are guarded by the state tables above. An event that does not match the current state
  is either already applied (no-op) or older than the current state (ignored). When the payload is ambiguous, the
  handler re-reads the object from Stripe rather than trusting the event's snapshot.
- Our own writes are idempotent too: confirm, transfer and refund each use a fixed idempotency key and a
  conditional update (`version`), so a retried request or a concurrent cron cannot charge or pay twice.

## 8. Scheduled jobs (CRON_SECRET; Vercel schedules come with G3)

| Route | Every | Does |
|---|---|---|
| `/api/internal/payments/auto-confirm` | 15 min | P2 for undisputed payments past `autoConfirmAt`. |
| `/api/internal/reconcile` | daily | Compares each open payment with Stripe (PaymentIntent, Transfer, Refund); retries held/failed transfers (T3/T4); emits an alert event on any mismatch between ledger and Stripe. Never moves money without a fixed idempotency key. |
| `/api/internal/outbox/drain` | 1 min | Publishes `payments.*` events. |

## 9. Events

Consumed: `marketplace.match.completed` (P1).
Emitted (outbox): `payments.charge.succeeded`, `payments.charge.failed` (Marketplace: posting suspension;
Notifications: the restaurant's owners; payload `cents`, `autoPaid`, `shiftEndAt` (T1106)),
`payments.payout.created` (Notifications: the worker; Marketplace: match `PAID`).

## 10. Additions to schema §5

- `LedgerAccount.PLATFORM_LOSS` — needed by the adopted failed-charge and refund defaults (L5, L6).
- `Payment.confirmedAt` (when P2 happened), `Payment.version` (optimistic concurrency for confirm/charge/transfer).
- Index `payment(status, auto_confirm_at)` for the auto-confirm job.
- T803: `proposedMinutes` (the restaurant's hours from `match.completed`, used by auto-confirm), `stripeChargeId`
  (for `source_transaction`), `stripeFeeCents` (L3 posted once), `chargeAttempt`, `transferAttempt` (T1303), `shiftEndAt`, `paidOutAt`.
- Marketplace `payment_hold` (one row per failed match): while a restaurant has any, `POST /postings` answers
  402 `PAYMENT_REQUIRED`. `charge.failed` adds the row, `charge.succeeded` removes it, and a late `charge.failed`
  is stale (same aggregate, older version). `payout.created` moves the match `COMPLETED → PAID`.
- `marketplace.match.completed` now carries `hourlyRateCents` (frozen on the offer) and `scheduledMinutes`.
- Manual SQL: the ledger line CHECK and the deferred balance trigger (init migration).

## 11. Open items for T800 / G6

- Counsel review of worker classification, tipped-wage rules and payout terms (G5).
- Confirm the two defaults in §2, the merchant of record, and the refund policy (platform absorbs).
- Enable Stripe Connect (Express) on the platform account; create the Connect webhook endpoint.
- Only then may `STRIPE_LIVE_MODE_ALLOWED` be set (G6).
