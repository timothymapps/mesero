# @mesero/notifications

Port **3006**. Delivers messages for events from the other services: web push, SMS and email, plus in-app
preferences. It consumes events and does not publish any.

## What it owns

Postgres schema `notifications` (role `svc_notifications`). Models in `prisma/schema.prisma`:

- `Preference` (per-user channel settings), `PushSubscription` (browser push endpoints), `SmsContact`: the one
  sanctioned copy of a phone number outside Core. It is set from `core.user.phone_verified`, used only to send
  SMS, and has an opt-out flag.
- `Delivery` (status enum `DeliveryStatus`).
- Infrastructure: `OutboxEvent`, `ProcessedEvent`.

Message text is built in `src/domain/templates.ts`. Channels live in `src/channels/` (`email`, `push`, `sms`).
Provider settings are `SMS_PROVIDER` (`console` or `twilio`) and `EMAIL_PROVIDER` (`console` or
`resend`).

## API routes

| Route | Purpose |
|---|---|
| `/api/v1/preferences/me` | Read and update the caller's notification preferences. |
| `/api/v1/push-subscriptions` | Register or remove a browser push subscription. |
| `/api/internal/events` | QStash consumer. Verifies the signature (current and next key) and fails closed. |
| `/api/internal/deliveries/send` | Sends queued deliveries (cron secret; `deliveries-send` schedule). |
| `/api/internal/sms/inbound` | Twilio inbound SMS webhook. |
| `/api/health` | Liveness. |

## Events

- Consumes: `core.user.phone_verified`, plus every type with a template in `src/domain/templates.ts`, including
  `core.membership.activated` and `.ended`, `workforce.shift.*`, `calendar.occupancy.conflict`,
  `marketplace.offer.*`, `marketplace.match.confirmed` and `.failed`, and `payments.payout.created`.
  Event types without a template are acknowledged and ignored.
- Publishes: none.

## Environment

See [docs/env.md](../../docs/env.md) and `.env.example`. Notable: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
`VAPID_SUBJECT` (the examples use placeholders; generate real keys with `web-push generate-vapid-keys`),
`FEATURE_SMS_NOTIFICATIONS` (kill switch for SMS spend), `SMS_DAILY_CAP_PER_USER`, `CRON_SECRET`.

## Commands

```bash
pnpm --filter @mesero/notifications dev          # next dev on :3006
pnpm --filter @mesero/notifications build
pnpm --filter @mesero/notifications start
pnpm --filter @mesero/notifications lint
pnpm --filter @mesero/notifications typecheck
pnpm --filter @mesero/notifications test         # vitest run; DB tests need NOTIFICATIONS_TEST_DATABASE_URL
pnpm --filter @mesero/notifications db:generate
pnpm --filter @mesero/notifications db:migrate:dev
pnpm --filter @mesero/notifications db:migrate:deploy
```
