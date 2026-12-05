# Environment variables (names only — never values)

> Part of `MIGRATION_PLAN.md`. Every app ships a `.env.example` with these names and **fake** values. Real values live in Vercel (per environment) and a git-ignored `.env.local`. `packages/env` (task T107) validates them with Zod at startup and **fails fast** with the variable name (never the value).

## Product switches (read through `packages/env`, never `process.env` directly)

| Variable | Default | Used by | Meaning |
|---|---|---|---|
| `PLATFORM_FEE_ENABLED` | `false` | payments, web (quote UI) | Master switch. **While `false`, the fee is always 0** and the UI shows no fee line. |
| `PLATFORM_FEE_BPS` | `0` | payments | Fee in basis points of worker pay (e.g. `1000` = 10%), charged **to the restaurant on top of pay**. Ignored when disabled. |
| `PLATFORM_FEE_MIN_CENTS` | `0` | payments | Minimum fee per payment when enabled. |
| `PLATFORM_FEE_MAX_CENTS` | `0` | payments | Cap per payment when enabled (`0` = no cap). |
| `OUTBOX_DRAIN_SCHEDULE` | `15m` | every app (build) | Read by each app's `vercel.ts` (`packages/deploy-config`) at build time. Cadence of the outbox drain and the other time-sensitive schedules: `daily`, `15m` (fastest Vercel Hobby allows for Schedules) or `minute` (Pro). Any other value fails the build. |
| `SUBSCRIPTION_REQUIRED` | `false` | web | While `false`, every restaurant has full entitlements and **no seat limit** (acquisition mode). When `true`, the Stripe subscription and seat limits apply. Seats (ACTIVE non-owner members) per price: `STRIPE_PRICE_ID_SMALL` 8, `STRIPE_PRICE_ID_MEDIUM` 20, `STRIPE_PRICE_ID_LARGE` unlimited (decided 2026-12-03; `apps/web/src/server/billing/plans.ts`). |
| `MIN_HOURLY_RATE_CENTS` | `0` | marketplace, payments | Posting/offer rate floor. **A human sets this after counsel review (gate G5).** Below it → `RATE_BELOW_MINIMUM`. |
| `PAY_HOURS_ADJUST_MAX_MINUTES` | `120` | payments | Max difference between confirmed and scheduled minutes. |
| `PAY_AUTO_CONFIRM_HOURS` | `24` | payments | Auto-confirm a completed shift this many hours after it ends if the restaurant does nothing and nobody disputes. |
| `PAY_DISPUTE_WINDOW_HOURS` | `48` | payments | |
| `PAY_TRANSFER_ALERT_ATTEMPTS` | `3` | payments | Stripe rejections of one worker transfer (each bumps `transfer_attempt`) before `payments.alert.raised` `TRANSFER_REJECTED` (T1303). |
| `OFFER_TTL_HOURS` | `48` | marketplace | Offers/applications expire after this. |
| `RESERVATION_TTL_SECONDS` | `300` | calendar | Default occupancy reservation lifetime (hard max 600). |
| `CONTACT_GRANT_AFTER_SHIFT_DAYS` | `7` | web | A BOOKING grant stays valid this many days after the shift ends. |
| `FEATURE_PUBLIC_GIG_BOARD` | `true` | marketplace, web | Public, unauthenticated gig browsing. |
| `FEATURE_SMS_NOTIFICATIONS` | `true` | notifications | Kill switch for SMS spend. |

**Fee computation (`packages/pricing`, T108):** `payCents = round_half_up(hourlyRateCents × confirmedMinutes / 60)`; if `PLATFORM_FEE_ENABLED` then `feeCents = clamp(round_half_up(payCents × BPS / 10000), MIN, MAX)` else `0`; `totalChargeCents = payCents + feeCents`. The worker always receives exactly `payCents`. **Stripe's own processing fees are not in this formula**; with the platform fee off, the platform absorbs them (recorded in the ledger as `STRIPE_FEES`).

## Shared by every app
| Variable | Notes |
|---|---|
| `NODE_ENV`, `VERCEL_ENV` | standard |
| `APP_URL` | public base URL of this app |
| `SERVICE_NAME` | `web` \| `workforce` \| `calendar` \| `marketplace` \| `payments` \| `notifications` |
| `SERVICE_JWT_PRIVATE_KEY` | PEM, ES256; each service signs its own outbound calls |
| `SERVICE_PUBLIC_KEYS` | JSON `{ "<service>": "<PEM>" }` of every service allowed to call this one |
| `WORKFORCE_URL`, `CALENDAR_URL`, `MARKETPLACE_URL`, `PAYMENTS_URL`, `NOTIFICATIONS_URL`, `CORE_URL` | base URLs |
| `CRON_SECRET` | shared secret that scheduled routes require |
| `EVENT_BUS` | `qstash` \| `memory` |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | when `EVENT_BUS=qstash` |
| `QSTASH_URL` | optional | QStash API base URL. Unset in deployed environments (https://qstash.upstash.io); the local demo points it at its relay (`scripts/demo`). |

## Per app
| App | Variables |
|---|---|
| **web** | `DATABASE_URL`, `DIRECT_URL` (role `core`) · `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` · `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` · `SMS_PROVIDER` (`twilio`\|`console`), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` · `OTP_RATE_LIMIT_PER_PHONE_HOUR` (`5`), `OTP_RATE_LIMIT_PER_IP_HOUR` (`20`), `OTP_ALLOWED_COUNTRY_CODES` (`+1`) · `BOT_PROTECTION_ENABLED` (`true`) · `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRICE_ID_SMALL`, `STRIPE_PRICE_ID_MEDIUM`, `STRIPE_PRICE_ID_LARGE` · `BLOB_READ_WRITE_TOKEN` (Sensitive, optional: private Blob store for photo/logo uploads, T1104; unset = uploads disabled) |
| **workforce** | `DATABASE_URL`, `DIRECT_URL` (role `workforce`) |
| **calendar** | `DATABASE_URL`, `DIRECT_URL` (role `calendar`) · `ICS_MAX_BYTES` (`1048576`), `ICS_MAX_OCCURRENCES` (`5000`), `ICS_WINDOW_PAST_DAYS` (`7`), `ICS_WINDOW_FUTURE_DAYS` (`90`) · `FEED_TOKEN_PEPPER` |
| **marketplace** | `DATABASE_URL`, `DIRECT_URL` (role `marketplace`) · `GIGS_RATE_LIMIT_PER_IP_MINUTE` (`60`) |
| **payments** | `DATABASE_URL`, `DIRECT_URL` (role `payments`) · `STRIPE_SECRET_KEY` (**test key**), `STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET` · `STRIPE_LIVE_MODE_ALLOWED` (`false`; code refuses a `sk_live_` key unless `true`) |
| **notifications** | `DATABASE_URL`, `DIRECT_URL` (role `notifications`) · `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` · `SMS_PROVIDER` (`twilio`\|`console`, default `console`), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` · `EMAIL_PROVIDER` (`console`\|`resend`, default `console`), `EMAIL_API_KEY`, `EMAIL_FROM` · `SMS_DAILY_CAP_PER_USER` (`5`) |

## Neon
- Project `soft-bar-66177962`, region `aws-us-east-2`, Postgres 18, database `neondb`, default branch `production` (**do not develop against it**). Create a long-lived parent branch `dev` from `production` and branch per task from `dev`. Use the **pooled** host for `DATABASE_URL` and the **direct** host for `DIRECT_URL`.
- History retention on this project is 1 day (can be changed in the console); take a snapshot before risky migrations.

## Validation rules (implemented in `packages/env`)
- Empty string = unset. Booleans accept `true/false/1/0` only. Secrets may be absent only when `NODE_ENV=test`.
- `SERVICE_PUBLIC_KEYS` defaults to `{}`. `SERVICE_NAME` defaults to the requested service.
- Stripe keys starting with `sk_live_` or `rk_live_` are refused unless `STRIPE_LIVE_MODE_ALLOWED=true`.
- Errors list variable names and reasons only, never values.
