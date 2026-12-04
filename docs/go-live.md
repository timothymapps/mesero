# Go-live checklist (T905 / G7, and every deferred human item)

Everything left before real users, in order. Each item needs a person: a third-party console, a legal decision,
a credential, or a click Claude must not make. Tick in this file (or in GitHub Project 1) as you go.

## 1. Credentials that touched the old repo (G1, deferred 2026-12-03)

Old commits still contain them (the Mobiscroll registry token in `.npmrc`, `session.json`). Rotating is the fix;
rewriting history is optional and needs a decision (it rewrites every commit hash).
- [ ] Revoke the Mobiscroll npm token.
- [ ] Rotate the Google OAuth client secret (create a new secret, delete the old one).
- [ ] Delete the old Facebook app secret (Facebook sign-in is gone).
- [ ] Roll the Stripe keys used by the old app.
- [ ] Decide: purge history (`git filter-repo`) or not. If yes, coordinate a force-push; Claude will not do it unasked.

## 2. Legal and money (G4, G5, G6 / T800)
- [ ] G4: approve Terms and Privacy as published at `/terminos` and `/privacidad`.
- [ ] G5: counsel on worker classification (contractor vs employee, Puerto Rico rules) and tipped-work minimums;
      set `MIN_HOURLY_RATE_CENTS` (payments, marketplace).
- [ ] G6: counsel + approval for payouts; confirm merchant of record; enable Stripe Connect (Express). Check that
      Express onboarding works for Puerto Rico workers with country `US`.
- [ ] G6: confirm the Connect account model found in the 2026-12-04 test-mode run: worker accounts are created
  with controller properties (Express dashboard, Stripe-hosted onboarding, `requirement_collection: stripe`),
  **Stripe liable for unrecoverable negative balances** (`losses.payments: stripe`), platform pays Stripe fees, and
  `card_payments` + `transfers` requested (transfers-only needs Stripe's approval). Check the live platform profile
  allows the same, or ask Stripe for transfers-only (recipient) approval.
- [ ] Counsel to confirm the defaults you approved (2026-12-03/04): failed charge → worker still paid, restaurant suspended from
      posting until settled; the platform absorbs Stripe processing fees while the platform fee is off.

## 3. Security review follow-ups (T901, `docs/security-review.md`)
- [x] F2: fixed 2026-12-04 (zod 4 migration, input arrays capped).
- [x] F4: accepted 2026-12-04; add the WAF rule in step 4.

## 4. Accounts and infrastructure (G3, G7, T903; steps in `docs/deploy.md`)
- [ ] Brand, domain, legal entity, support email.
- [ ] Vercel: team plan (Hobby or Pro); six projects. `OUTBOX_DRAIN_SCHEDULE` defaults to `15m`; set `minute` on Pro.
- [ ] Environment variables per `docs/env.md` (Production and Preview), Sensitive where marked.
- [ ] Neon: production plan, backups / history retention, service roles via `infra/sql` (never the console);
      Neon integration for preview branches.
- [ ] GitHub Environments `production` / `preview` with `MIGRATE_URL_<APP>` secrets (release workflow).
- [ ] Google OAuth: production client with the real domain's redirect URI.
- [ ] Twilio: Verify service, Messaging Service, US sender registration (A2P 10DLC or toll-free verification),
      spend cap; inbound SMS webhook → notifications.
- [ ] VAPID key pair for web push (notifications private key; web public key).
- [ ] QStash account (`EVENT_BUS=qstash`, token + signing keys on every project).
- [ ] Stripe webhooks (platform, Connect, Billing) to the URLs in `docs/deploy.md`.
- [ ] Vercel WAF rate-limit rules from `docs/deploy.md`.
- [ ] Status page.

## 5. Live runs (deferred from M2 and M5–M8)
Paste credentials into the `.env` files yourself; Claude runs the checks and never reads them back.
- [ ] Google sign-in on the deployed domain (M2).
- [ ] Phone sign-in with real SMS through Twilio Verify (M2, E7).
- [ ] Web push and SMS notifications, including STOP/START (M7).
- [ ] Stripe test mode end to end: Connect onboarding, save a card, confirm hours, charge, transfer, refund,
      dispute (M8), with `stripe listen` forwarding to both webhook routes. Includes the card form under the CSP.
- [ ] E22/E23 on the deployed preview (kill an instance mid-request; same request on another instance).
- [ ] Gate M6 walk-through on the deployed preview (post → public board → apply → accept → reveal phone).

## 6. Switches at launch
- [ ] `PLATFORM_FEE_ENABLED` stays `false` until decided; `SUBSCRIPTION_REQUIRED` stays `false` until decided.
- [ ] `STRIPE_LIVE_MODE_ALLOWED=true` and live keys only after G6.
- [ ] `FEATURE_PUBLIC_GIG_BOARD`, `FEATURE_SMS_NOTIFICATIONS` on when Twilio registration is done.

## Sign-off
- [ ] Appendix E green (CI), security review closed, legacy code gone (T902), this checklist complete.
      Signed: ____________  Date: ________
