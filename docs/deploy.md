# Deploying to Vercel (T903)

Six Vercel projects, one per app, all from this repository. Config lives in code: each `apps/<app>/vercel.ts`
calls `vercelConfig(app, process.env)` from `packages/deploy-config/src/schedules.ts` (region, schedules). Which
variables each project needs: `docs/env.md` (generated, checked in CI).

## One-time setup (human: needs your Vercel, Neon and GitHub accounts)

1. **Projects**: create `mesero-web`, `mesero-workforce`, `mesero-calendar`, `mesero-marketplace`,
   `mesero-payments`, `mesero-notifications` from this repo. Root Directory = `apps/<app>`; keep "Include files
   outside the root directory" on (vercel.ts imports `packages/deploy-config`). Framework Next.js; default build
   and install commands (pnpm is detected from the lockfile; `postinstall` runs `prisma generate`).
2. **Ignored build step** (optional, saves builds): `npx turbo-ignore` per project.
3. **Environment variables**: per `docs/env.md`, for Production and Preview. Each `*_URL` service variable points
   at the matching project's domain; `APP_URL` is the project's own public URL (QStash and Stripe/Twilio signatures
   are checked against it). Mark Sensitive ones as Sensitive.
4. **Neon previews**: install the Neon integration with branch-per-preview on the projects that own a schema.
   The integration's `DATABASE_URL` is the owner role; override `DATABASE_URL` / `DIRECT_URL` per service with
   the service role on the preview branch (roles are created by the scripts in `infra/sql`, never by the console).
5. **GitHub Environments** `production` and `preview`: secrets `MIGRATE_URL_WEB`, `MIGRATE_URL_WORKFORCE`,
   `MIGRATE_URL_CALENDAR`, `MIGRATE_URL_MARKETPLACE`, `MIGRATE_URL_PAYMENTS`, `MIGRATE_URL_NOTIFICATIONS` (each
   service's migration role, unpooled host). Unset secrets make the release job skip that service.
6. **Firewall** (Vercel WAF, per project): rate-limit rules below.
7. **Webhooks**: Stripe platform → `mesero-payments` `/api/webhooks/stripe`; Stripe Connect →
   `/api/webhooks/stripe-connect`; Stripe Billing (subscription) → `mesero-web` `/api/webhooks/stripe`;
   Twilio inbound SMS → `mesero-notifications` `/api/internal/sms/inbound`.
8. **Blob store** (worker photos, restaurant logos; T1104): `mesero-blob`, store id `store_UCPkKHpGUibiI3XO`, region
   `iad1`, access **private** (created 2026-12-04). Connected (2026-12-04) to the Vercel project `mesero` (production + preview); when the per-service projects exist, connect it to `mesero-web` only (Store → Connect Project),
   which sets `BLOB_READ_WRITE_TOKEN` (Sensitive). No other service and no browser gets the token or a Blob URL:
   images are served by `mesero-web` after an access check. Locally the token goes in `.demo/blob.env`
   (git-ignored), pasted by you. The store id and region are not secrets; the token is.
   How it is used (T1104): uploads are Server Actions on `mesero-web` (OWNER for logos), re-encoded to 512 px WebP
   and stored at `photos/<uuid>.webp` / `logos/<uuid>.webp` with `access: 'private'`. The stored `photoUrl` /
   `logoUrl` is the app's own route `https://<web host>/api/images/<photos|logos>/<uuid>`, served after an access
   check (see `docs/security-review.md`). So **the web host must be in `IMAGE_URL_HOSTS`** on both `mesero-web` and
   `mesero-marketplace`, e.g. `IMAGE_URL_HOSTS=lh3.googleusercontent.com,<web host>`; otherwise uploaded photos and
   logos are dropped as "not allowed" and initials are shown. In development the web origin is
   `http://localhost:3000`, already allowed when `NODE_ENV=development`. Without the token, "Subir foto" and
   "Subir logo" are disabled with a message; nothing else changes.
   **Set 2026-12-04** on the Vercel project `mesero` (production + preview):
   `IMAGE_URL_HOSTS=lh3.googleusercontent.com,mesero-seven.vercel.app`. When the marketplace project exists, give it
   the **same value**; when a custom domain is added, append it to both. Preview deployments get their own
   `*.vercel.app` host (exact match only), so uploaded images show initials on previews unless that host is added.

## Schedules

Static Vercel Schedules, defined in `JOBS` (`packages/deploy-config`). Path targets with `GET`; every target route
checks `Authorization: Bearer $CRON_SECRET` (tests assert each scheduled path is such a route and that no such
route is left unscheduled). `OUTBOX_DRAIN_SCHEDULE` (set on every project) picks the cadence of the time-sensitive
jobs: `15m` (default; fastest on Hobby), `minute` (Pro), `daily`.

| Project | Schedule | Cadence |
|---|---|---|
| web | `outbox-drain`, `invites-purge` | switch; 04:17 PR |
| workforce | `outbox-drain` | switch |
| calendar | `outbox-drain`, `occupancy-expire` | switch |
| marketplace | `outbox-drain`, `offers-expire`, `matches-retry`; `postings-expire`; `recommendations-refresh` | switch; hourly; 03:30 PR |
| payments | `outbox-drain`; `auto-confirm`; `reconcile` | switch; hourly; 04:45 PR |
| notifications | `deliveries-send` | switch |

New schedules start active in Production and **inactive in Preview** (enable per branch with
`vercel schedules enable <name> --git-branch <branch>`). Keep names stable: renaming resets history.
Follow-up: move to private `function` targets (`handleSchedule` + `schedule/v1beta` trigger) once a deployment
exists to read the build-output function paths from; that removes the public routes and `CRON_SECRET`.

## Migrations (release step)

`.github/workflows/release.yml`: on push to `main` (or manually per environment), `prisma migrate deploy` per
service, one at a time. Never in the Vercel build. Because Vercel deploys independently, every migration must be
backward compatible with the code currently live (expand → deploy code → contract in a later release).

## Rate limits and bot protection

In code: OTP send/verify (Better Auth, database-backed, plus per-phone/IP caps), BotID on sign-in, `/api/v1/gigs*`
per-IP limit in Marketplace, photo/logo uploads 10 per user per hour (T1104). At the edge (Vercel WAF rules to add):
- `mesero-web`: `/api/auth/phone-number/send-otp`: 10 requests / minute / IP, then deny.
- `mesero-web`: `/gigs*`: 120 / minute / IP, then challenge.
- `mesero-marketplace`: `/api/v1/gigs*`: 120 / minute / IP, then deny.
- `mesero-calendar`: `/api/feed/*`: 60 / minute / IP, then deny (security review F4).

## Region

All functions in `iad1` (next to Neon `us-east-1`).
