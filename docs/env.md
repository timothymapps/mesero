# Environment variables per Vercel project

<!-- Generated from packages/env (envManifest). Do not edit by hand:
     UPDATE_ENV_DOC=1 pnpm --filter @mesero/deploy-config test -->

Projects: `mesero-web` (root `apps/web`), `mesero-workforce` (root `apps/workforce`), `mesero-calendar` (root `apps/calendar`), `mesero-marketplace` (root `apps/marketplace`), `mesero-payments` (root `apps/payments`), `mesero-notifications` (root `apps/notifications`).
Names only, never values. Meanings and defaults: `docs/plan/env.md`. Set each variable for Production and
Preview separately; mark **Sensitive** ones as Sensitive in Vercel. `SERVICE_NAME` is the app name.
`OUTBOX_DRAIN_SCHEDULE` is read at build time by `vercel.ts` (see `docs/deploy.md`), not by `@mesero/env`.

| Variable | web | workforce | calendar | marketplace | payments | notifications | Sensitive | Required | Default |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|---|
| `NODE_ENV` | ● | ● | ● | ● | ● | ● |  |  | `development` |
| `VERCEL_ENV` | ● | ● | ● | ● | ● | ● |  |  |  |
| `APP_URL` | ● | ● | ● | ● | ● | ● |  | yes |  |
| `SERVICE_NAME` | ● | ● | ● | ● | ● | ● |  |  |  |
| `SERVICE_JWT_PRIVATE_KEY` | ● | ● | ● | ● | ● | ● | yes | yes |  |
| `SERVICE_PUBLIC_KEYS` | ● | ● | ● | ● | ● | ● |  |  | `{}` |
| `WORKFORCE_URL` | ● | ● | ● | ● | ● | ● |  |  |  |
| `CALENDAR_URL` | ● | ● | ● | ● | ● | ● |  |  |  |
| `MARKETPLACE_URL` | ● | ● | ● | ● | ● | ● |  |  |  |
| `PAYMENTS_URL` | ● | ● | ● | ● | ● | ● |  |  |  |
| `NOTIFICATIONS_URL` | ● | ● | ● | ● | ● | ● |  |  |  |
| `CORE_URL` | ● | ● | ● | ● | ● | ● |  |  |  |
| `CRON_SECRET` | ● | ● | ● | ● | ● | ● | yes | yes |  |
| `EVENT_BUS` | ● | ● | ● | ● | ● | ● |  |  | `memory` |
| `QSTASH_TOKEN` | ● | ● | ● | ● | ● | ● | yes | if `EVENT_BUS=qstash` |  |
| `QSTASH_CURRENT_SIGNING_KEY` | ● | ● | ● | ● | ● | ● | yes | if `EVENT_BUS=qstash` |  |
| `QSTASH_NEXT_SIGNING_KEY` | ● | ● | ● | ● | ● | ● | yes | if `EVENT_BUS=qstash` |  |
| `QSTASH_URL` | ● | ● | ● | ● | ● | ● |  |  |  |
| `DATABASE_URL` | ● | ● | ● | ● | ● | ● | yes | yes |  |
| `DIRECT_URL` | ● | ● | ● | ● | ● | ● | yes | yes |  |
| `BETTER_AUTH_SECRET` | ● |  |  |  |  |  | yes | yes |  |
| `BETTER_AUTH_URL` | ● |  |  |  |  |  |  | yes |  |
| `GOOGLE_CLIENT_ID` | ● |  |  |  |  |  |  | yes |  |
| `GOOGLE_CLIENT_SECRET` | ● |  |  |  |  |  | yes | yes |  |
| `SMS_PROVIDER` | ● |  |  |  |  | ● |  |  | `console` |
| `TWILIO_ACCOUNT_SID` | ● |  |  |  |  | ● |  | if `SMS_PROVIDER=twilio` |  |
| `TWILIO_AUTH_TOKEN` | ● |  |  |  |  | ● | yes | if `SMS_PROVIDER=twilio` |  |
| `TWILIO_VERIFY_SERVICE_SID` | ● |  |  |  |  |  |  | if `SMS_PROVIDER=twilio` |  |
| `OTP_RATE_LIMIT_PER_PHONE_HOUR` | ● |  |  |  |  |  |  |  | `5` |
| `OTP_RATE_LIMIT_PER_IP_HOUR` | ● |  |  |  |  |  |  |  | `20` |
| `OTP_ALLOWED_COUNTRY_CODES` | ● |  |  |  |  |  |  |  | `+1` |
| `BOT_PROTECTION_ENABLED` | ● |  |  |  |  |  |  |  | `true` |
| `STRIPE_SECRET_KEY` | ● |  |  |  | ● |  | yes | yes |  |
| `STRIPE_WEBHOOK_SECRET` | ● |  |  |  | ● |  | yes | yes |  |
| `STRIPE_LIVE_MODE_ALLOWED` | ● |  |  |  | ● |  |  |  | `false` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | ● |  |  |  |  |  |  | yes |  |
| `STRIPE_PRICE_ID_SMALL` | ● |  |  |  |  |  |  | yes |  |
| `STRIPE_PRICE_ID_MEDIUM` | ● |  |  |  |  |  |  | yes |  |
| `STRIPE_PRICE_ID_LARGE` | ● |  |  |  |  |  |  | yes |  |
| `BLOB_READ_WRITE_TOKEN` | ● |  |  |  |  |  | yes |  |  |
| `DEMO_BLOB_DIR` | ● |  |  |  |  |  |  |  |  |
| `PLATFORM_FEE_ENABLED` | ● |  |  |  | ● |  |  |  | `false` |
| `PLATFORM_FEE_BPS` | ● |  |  |  | ● |  |  |  | `0` |
| `PLATFORM_FEE_MIN_CENTS` | ● |  |  |  | ● |  |  |  | `0` |
| `PLATFORM_FEE_MAX_CENTS` | ● |  |  |  | ● |  |  |  | `0` |
| `SUBSCRIPTION_REQUIRED` | ● |  |  |  |  |  |  |  | `false` |
| `CONTACT_GRANT_AFTER_SHIFT_DAYS` | ● |  |  |  |  |  |  |  | `7` |
| `FEATURE_PUBLIC_GIG_BOARD` | ● |  |  | ● |  |  |  |  | `true` |
| `IMAGE_URL_HOSTS` | ● |  |  | ● |  |  |  |  | `lh3.googleusercontent.com` |
| `ICS_MAX_BYTES` |  |  | ● |  |  |  |  |  | `1048576` |
| `ICS_MAX_OCCURRENCES` |  |  | ● |  |  |  |  |  | `5000` |
| `ICS_WINDOW_PAST_DAYS` |  |  | ● |  |  |  |  |  | `7` |
| `ICS_WINDOW_FUTURE_DAYS` |  |  | ● |  |  |  |  |  | `90` |
| `FEED_TOKEN_PEPPER` |  |  | ● |  |  |  | yes | yes |  |
| `RESERVATION_TTL_SECONDS` |  |  | ● |  |  |  |  |  | `300` |
| `GIGS_RATE_LIMIT_PER_IP_MINUTE` |  |  |  | ● |  |  |  |  | `60` |
| `MIN_HOURLY_RATE_CENTS` |  |  |  | ● | ● |  |  |  | `0` |
| `OFFER_TTL_HOURS` |  |  |  | ● |  |  |  |  | `48` |
| `STRIPE_CONNECT_WEBHOOK_SECRET` |  |  |  |  | ● |  | yes | yes |  |
| `PAY_HOURS_ADJUST_MAX_MINUTES` |  |  |  |  | ● |  |  |  | `120` |
| `PAY_AUTO_CONFIRM_HOURS` |  |  |  |  | ● |  |  |  | `24` |
| `PAY_DISPUTE_WINDOW_HOURS` |  |  |  |  | ● |  |  |  | `48` |
| `PAY_TRANSFER_ALERT_ATTEMPTS` |  |  |  |  | ● |  |  |  | `3` |
| `VAPID_PUBLIC_KEY` |  |  |  |  |  | ● |  | yes |  |
| `VAPID_PRIVATE_KEY` |  |  |  |  |  | ● | yes | yes |  |
| `VAPID_SUBJECT` |  |  |  |  |  | ● |  | yes |  |
| `TWILIO_MESSAGING_SERVICE_SID` |  |  |  |  |  | ● |  | if `SMS_PROVIDER=twilio` |  |
| `EMAIL_PROVIDER` |  |  |  |  |  | ● |  |  | `console` |
| `EMAIL_API_KEY` |  |  |  |  |  | ● | yes | if `EMAIL_PROVIDER=resend` |  |
| `EMAIL_FROM` |  |  |  |  |  | ● |  | if `EMAIL_PROVIDER=resend` |  |
| `SMS_DAILY_CAP_PER_USER` |  |  |  |  |  | ● |  |  | `5` |
| `FEATURE_SMS_NOTIFICATIONS` |  |  |  |  |  | ● |  |  | `true` |
