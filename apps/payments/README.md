# @mesero/payments

Port **3005**. Money movement through Stripe: restaurant card charges for completed gig shifts, payouts to worker
Connect accounts, and the ledger. Stripe test mode only until the human go-live gate (G6).

Read [docs/payments.md](../../docs/payments.md) first. It has the design, the open decisions and the money rules.

## What it owns

Postgres schema `payments` (role `svc_payments`). Models in `prisma/schema.prisma`:

- `ConnectedAccount` (worker Stripe connected accounts), `CustomerRef` (restaurant Stripe customers).
- `Payment` (status enum `PaymentStatus`), `LedgerEntry` (accounts in `LedgerAccount`).
- `StripeEvent` (processed Stripe webhooks), `IdempotencyKey`, `OutboxEvent`, `ProcessedEvent`.

Pay and fee math comes from `packages/pricing`. The platform fee is off (`PLATFORM_FEE_ENABLED=false`), so the fee
is 0.

## API routes

| Route | Purpose |
|---|---|
| `/api/v1/accounts`, `/api/v1/accounts/me` | Worker connected account. |
| `/api/v1/payment-methods`, `/setup`, `/confirm` | Restaurant card setup. |
| `/api/v1/charges` | Restaurant charges. |
| `/api/v1/earnings` | Worker earnings view. |
| `/api/v1/pricing/quote` | Pay and fee quote. |
| `/api/v1/payments/[matchId]/confirm`, `.../dispute` | Restaurant confirms hours or disputes. |
| `/api/v1/admin/payments/[matchId]/resolve`, `.../write-off` | Admin resolution (no issuer yet; see security review F5). |
| `/api/webhooks/stripe` | Stripe platform webhook. |
| `/api/webhooks/stripe-connect` | Stripe Connect webhook. |

Operational routes: `/api/health`, `/api/internal/events`, `/api/internal/outbox/drain`,
`/api/internal/payments/auto-confirm`, `/api/internal/reconcile` (cron secret).

## Events

- Publishes: `payments.charge.succeeded`, `payments.charge.failed`, `payments.payout.created`,
  `payments.alert.raised`.
- Consumes: `marketplace.match.completed` (creates the payment). Handler: `src/server/events/consumer.ts`.

## Environment

See [docs/env.md](../../docs/env.md) and `.env.example`. Required: `STRIPE_SECRET_KEY` (test key),
`STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`. A live key (`sk_live_` or `rk_live_`) is refused unless
`STRIPE_LIVE_MODE_ALLOWED=true`, and only the G6 step may set that. Timing switches: `PAY_AUTO_CONFIRM_HOURS`,
`PAY_DISPUTE_WINDOW_HOURS`, `PAY_HOURS_ADJUST_MAX_MINUTES`; `PAY_TRANSFER_ALERT_ATTEMPTS` (rejected worker
transfers before an alert).

## Commands

```bash
pnpm --filter @mesero/payments dev          # next dev on :3005
pnpm --filter @mesero/payments build
pnpm --filter @mesero/payments start
pnpm --filter @mesero/payments lint
pnpm --filter @mesero/payments typecheck
pnpm --filter @mesero/payments test         # vitest run; DB tests need PAYMENTS_TEST_DATABASE_URL
pnpm --filter @mesero/payments db:generate
pnpm --filter @mesero/payments db:migrate:dev
pnpm --filter @mesero/payments db:migrate:deploy
```
