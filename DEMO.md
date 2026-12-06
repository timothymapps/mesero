# MeseroPR local demo

A walk-through of the whole app on your machine, with fake data. This file is the script for recording the demo
**and** the coverage tracker: every screen and flow is listed with its status. Update it whenever a feature
lands or a demo run finds something (add a row to the run log at the end).

Status key: ✅ shown and working · ⚠️ works with a caveat · ⛔ blocked (reason given) · ⬜ not demoed yet

---

## 1. Run it

```bash
# once: local Postgres on 54329 (see README / infra/README), then
node scripts/demo/setup.mjs            # new mesero_demo DB, keys in .demo/, migrations, seed, event backfill
node scripts/demo/run.mjs              # six apps + local QStash relay + scheduler; Ctrl+C stops all
node scripts/demo/workers.mjs          # (optional, apps running) worker profiles + shared availability
node scripts/demo/setup.mjs --reset    # start over from a clean database
node scripts/demo/setup.mjs --dry-run  # (no writes) lists the images and rows setup would create (DEMO3 §3)
node scripts/demo/setup.mjs --reset --demo3     # DEMO3: plus La Placita's extra staff (add --dry-run to preview)
node scripts/demo/demo3.mjs            # DEMO3 (apps running, after workers.mjs): availability, last week, the overlapping gig
node scripts/demo/shift-gig.mjs --minutes -60   # (apps optional) move a gig one hour earlier; see below
```

- **Moving a gig in time (T1305)**: time-based steps wait for the gig to start. `shift-gig.mjs` moves the gig's
  `workforce.shift`, its `marketplace.posting` and the booked worker's `calendar.occupancy_block` by the same minutes,
  in one transaction. Flags: `--minutes -60` (required; negative = earlier), `--shift <id>` (that gig) or `--from HH:MM`
  (the gig starting at that Puerto Rico time today); with neither it picks the earliest upcoming gig. `--dry-run`
  prints the change and rolls it back. It prints ids and Puerto Rico times only, and refuses any database that is not
  `mesero_demo` on localhost or 127.0.0.1 (same `DEMO_PG` as `setup.mjs`).
- **Time zone**: Puerto Rico is UTC-4 all year. Git Bash `date` has no `America/Puerto_Rico` zone and silently shows
  UTC, so read Puerto Rico time with `node -e "console.log(new Date().toLocaleTimeString('es-PR',{timeZone:'America/Puerto_Rico'}))"`.

- Apps: web http://localhost:3000 · workforce 3002 · calendar 3003 · marketplace 3004 · payments 3005 · notifications 3006
- Logs: `.demo/logs/<app>.log`, `relay.log` (every event delivery), `scheduler.log` (only failing jobs).
- Phone sign-in codes are printed in `.demo/logs/web.log` (no SMS is sent):
  `grep -iE "otp|código|code" .demo/logs/web.log | grep -v "GET\|POST" | tail -1`
- Sign out: "Cerrar sesión" in either header.
- Stripe test mode: keys in `.demo/stripe.env` (§5). Google sign-in uses your local OAuth client from `apps/web/.env.local`.
- Uploads (photos, logos): your private Blob token in `.demo/blob.env` (git-ignored; `setup.mjs` passes it to web only).
- Worker photos (Sofía, María, José): `apps/web/public/demo/faces/` (Unsplash, local only, excluded from git); set by `workers.mjs`.

## 2. Accounts (fake, from `apps/web/prisma/seed.ts`)

| Who | Phone | Role |
|---|---|---|
| Admin Plataforma | +1 787-555-0001 | platform admin |
| Carmen Ortiz | +1 787-555-0002 | owner, **La Placita** (San Juan, pooled tips) |
| Luis Rivera | +1 787-555-0003 | owner, **El Fogón** (Ponce, individual tips) |
| Ana Rodríguez | +1 787-555-0010 | staff at La Placita (permanent) and El Fogón (gig) |
| José Martínez | +1 787-555-0011 | staff at La Placita (gig) |
| María Santiago | +1 787-555-0012 | pending request at La Placita |
| Pedro Colón | +1 787-555-0013 | invited to El Fogón; minimum $18/h (filtered out of $16 gigs) |
| Sofía Torres | +1 787-555-0014 | ended at El Fogón; profile created live in the demo |
| Diego Vázquez | +1 787-555-0015 | rejected at El Fogón |

`workers.mjs` gives Ana, José, María, Pedro and Diego gig profiles, and shares Fri/Sat 4 PM–midnight availability
(all six workers, Sofía included) with La Placita.

Sidebar worker links (T1208): Core shows them to anyone with a `core.worker_profile_ref` row, written when
marketplace emits `marketplace.profile.updated` on a profile save. There is no backfill: `workers.mjs` saves every
demo profile through the API (Sofía's too, if she made one), so re-running it with the apps up gives each one its
row. Do that once on a demo database made before T1208. Users without an owner or manager role see worker links
anyway.

## 3. The script (record in this order)

**Full run (owner request, 2026-12-05):** the recording covers every step in A–F, not only the ✅ ones. Before it:
the apps and `stripe listen` are running, and `node scripts/demo/workers.mjs` has been re-run once (it re-saves every
worker profile, which fills Core's worker-profile list from T1208).

### A. Public site (signed out)
1. ⬜ Home `/` (redesigned, M12) — illustrated hero ("Busco personal" / "Busco turnos"), scroll slowly on a wide
   window to show the gentle parallax, "¿Qué es MeseroPR?" with the sample week, Cómo funciona, Para restaurantes /
   Para trabajadores, the navy tips band, the closing band. Optional: narrow the window to show the phone layout.
2. ✅ Gig board `/gigs` — filters (town, position, date, minimum rate, tips). Empty until step C4.
3. ⬜ About `/about`, Terms `/terminos`, Privacy `/privacidad`.
4. ⬜ Restaurant public page `/r/la-placita-sj01` — signed out it shows initials, not the logo (T1104).
5. ⬜ Sign-in page (M12) — split layout with the illustration, "Busco turnos / Tengo un restaurante" choice
   (decides where you land after signing in).

### B. Owner: Carmen (La Placita)
1. ✅ Sign in `/login` — accept terms, phone, code from the log.
2. ✅ My restaurants `/restaurants` — La Placita with Configuración / Invitaciones / Pagos.
   New (T1204/T1206): the navy sidebar "Mi restaurante: La Placita" — Horario, Equipo, Cubrir turnos, Buscar
   personal, Pagos, Configuración — read from the `nav_link` table by user type.
3. ✅ Team `/team/<id>` — María's pending request (Contratar / Rechazar), Ana and José with verified phones.
4. ⬜ "Ver teléfono" on Ana (the only phone-reveal path; logged in `ContactAccessLog`).
5. ⬜ Hire María (membership → workforce StaffRef via events; she appears on the board).
6. ⬜ Invites `/restaurants/<id>/invites` — create an invite link; open it as another user (`/join/<token>`).
7. ⬜ Settings `/restaurants/<id>/settings` — tip policy and note; listing on the public board; **"Subir logo"**
   (private Blob store, T1104) → the logo shows on the gig card for signed-in workers.
8. ⬜ Positions `/restaurants/<id>/positions` ("Puestos" on Mis restaurantes) — "Agregar puestos comunes",
   add one, rename, archive and restore. A new restaurant lands here after "Crear restaurante" (welcome line);
   with no positions the schedule shows a banner linking here (M10, T1000–T1002).
9. ⬜ Weekly schedule `/schedule/<id>` (redesigned, T1203) — week view: people as rows, "Sin asignar" on top, today in
   pale blue, cards with time + status (Abierto / Confirmado / Pendiente / Cancelado). "+" in a cell or
   "Nuevo turno" opens the editor (date, times, position, assignee); keyboard: arrows + Enter. Role filter.
   "Publicar semana" turns Pendiente into Confirmado/Abierto.
10. ⬜ "Vista por horas" — drag to create, move / resize, drag an open shift onto a person; "Copiar semana anterior".
11. ✅ Open shifts `/schedule/<id>/gaps`.
12. ⬜ Hours `/schedule/<id>/hours`.
13. ✅ Post a gig `/offers/<id>` — Bartender, Sat 6–11 PM, $16/h, note. Appears on `/gigs` with estimated pay.
14. ✅ Fill gaps `/fill-gaps/<id>` — ranked workers with reasons (needs `workers.mjs`).
15. ⬜ Send an offer to a recommended worker from Fill gaps.
16. ⬜ Find staff `/find-staff/<id>` — search by position/town/rate.
17. ✅ Payments `/payments/<id>` — "Añadir tarjeta" (Stripe card form, test card 4242), "Horas por confirmar", Cargos.
    New: **Pago automático** card (Desactivado / Todos / Solo algunos trabajadores) — T1105.
18. ⬜ Ratings `/ratings/<id>` — after a completed match.

### C. Worker: Sofía (gig worker)
1. ✅ Sign in as Sofía.
2. ✅ Profile `/me/profile` — bio, positions, towns on a clickable map of Puerto Rico (green = marked; list under
   "Ver lista de pueblos"), preferred days and hours, max hours, minimum rate, visible.
   New: photo section — "Subir foto" (private upload) or "Usar mi foto de Google" (opt-in), "Quitar foto" (red).
   Sidebar "Mi trabajo": Mis turnos, Disponibilidad, Calendario, Trabajos para ti, Mis solicitudes, Mi perfil,
   Mis ganancias (T1206/T1208).
3. ✅ Payouts `/me/payouts` — "Configurar pagos" opens Stripe Connect onboarding (**you** fill Stripe's page with its test
   values; Claude does not type identity or bank data); back in the app: "Tu cuenta de pago está activa."
   Then apply to the gig: "Solicitud enviada."
4. ⬜ For you `/for-you` — recommended gigs.
5. ⬜ Availability `/me/availability` — weekly rules, share with a restaurant.
6. ⬜ Calendar `/me/calendar` — subscribe URL (ICS feed); import a calendar; "Revocar enlace" (light red, T1209).
7. ⬜ My shifts `/me/shifts`, hours `/me/hours`, earnings `/earnings`, applications `/applications`.
8. ⬜ Notifications `/me/notifications` — channels; web push permission (VAPID keys are demo keys).

### D. Staff: Ana (permanent employee)
1. ⬜ My shifts — the Friday shift Carmen published. Sidebar shows only employee links (no restaurant group).
2. ⬜ Time off (T1505). Ana: Mis turnos → tab **Días libres y cambios** (`/me/time-off`, next to Mis horas).
   Under **La Placita** → "Pedir días libres": Desde = Hasta = next Saturday, Motivo "Boda de mi prima" → **Pedir días
   libres**. *Look for:* "Solicitud enviada. Tu encargado la revisará."; under "Mis días libres" the Saturday shows
   **Pendiente** with the reason and a **Retirar** button (try it on a second request: it turns **Retirada**).
   Carmen: Horario → **Solicitudes del personal** (`/schedule/<id>/requests`): Ana Rodríguez, the Saturday, "Motivo: Boda de
   mi prima" → **Aprobar** ("Aprobada."). Back on Horario, Saturday in Ana's row reads "Tiene el día libre aprobado"
   (T1600) and any shift of hers that day is marked as a conflict. Ana reloads: **Aprobada**. The reason is only on
   Ana's page and Carmen's (owners and managers); other staff never see it.
3. ⬜ Swap (T1505). Ana, same page → "Pasar un turno a un compañero": pick her published Friday shift and José →
   **Pedir cambio** ("Cambio pedido…"; listed as "Se lo pasas a José Martínez" · Pendiente). José sees it on his
   `/me/time-off` as "Ana Rodríguez te lo pasa". Carmen → Solicitudes del personal → Cambios de turno: "Ana Rodríguez → José Martínez" →
   **Aprobar**; the Friday card moves to José on the board. If José already works then, the approval says "Esa
   persona ya tiene algo a esa hora."

### E. Match end to end (needs Stripe test mode)
Recording plan: Claude posts a gig that starts a few minutes into the recording (completion opens only once the
shift has started), Sofía applies, Carmen accepts; once it starts, Carmen marks it worked and confirms the hours.
Steps 3, 5 and 6 need the gig to have started: instead of waiting, run `node scripts/demo/shift-gig.mjs --minutes -60`
(§1, T1305) after the acceptance, then reload the page.
1. ✅ Worker applies → owner accepts (`/offers/<id>`) → `match.confirmed` reaches every service (relay log).
   Owner now sees the applicant as "Sofía T." with photo, ★ rating (or "Nuevo") and positions (T1101).
2. ⬜ Shift assigned on the board; contact grant created; "Ver teléfono" allowed until N days after the shift.
3. ✅ "Marcar como trabajado" (`/ratings/<id>`) → "Horas por confirmar" on Pagos → "Confirmar horas" → charge
   $16.00 on the test card → transfer to Sofía's connected account → Cargos shows "Pagado". Ledger balanced
   (Stripe fee 76¢ borne by the platform: the platform fee is off).
4. ⬜ Ratings both ways; Sofía's earnings `/earnings`; "Bloquear trabajador" is solid red (T1209).
5. ⬜ **Pago automático** (T1105): Carmen sets it to "Todos" (or only Sofía) on Pagos; a second short gig is accepted
   and marked worked → it is charged and paid with no "Confirmar horas"; Cargos shows the "Pago automático" badge.
6. ⬜ **Failed charge → owner notified** (T1106): switch Carmen's card to Stripe's published decline-after-attach test
   card (4000 0000 0000 0341), repeat step 5 → the charge fails, Sofía is still paid (payment hold), and
   `notifications.log` shows Carmen's urgent message "No pudimos cobrar el pago automático de $… Revisa tu tarjeta
   en Pagos." with the link to Pagos.
   Sofía's payout after a failed charge comes from the platform's **available** Stripe balance (there is no charge to
   fund it). A new test account has $0 available, so `setup.mjs` tops it up with $500 through
   `pm_card_bypassPending` (only with an `sk_test_` key in `.demo/stripe.env`; live keys are refused). Without funds
   Stripe rejects the transfer (`balance_insufficient`): the payment stays held ("En proceso"), each rejection moves
   to a new transfer attempt key, the next reconcile pays once funds exist, and after 3 rejections
   `payments.alert.raised` (`TRANSFER_REJECTED`) is emitted. While the charge stays failed, "Publicar turno" answers
   "Tienes un cobro pendiente. Actualiza tu tarjeta en Pagos para publicar turnos." with a link to Pagos (T1303).

### F. Behind the scenes (show in a terminal)
1. ✅ `relay.log` — every event and which service accepted it.
2. ⬜ `notifications.log` — console SMS / push for shift published, offer received, failed charge (E37), etc.
3. ⬜ Kill one service (e.g. calendar), keep working, restart it: events arrive late, once (E21).

## 4. Open decisions

- ~~Weekly schedule look~~ resolved by T1203 (team-by-day week view; the 24-hour timeline is "Vista por horas").
- ~~Stripe test keys~~ done 2026-12-04.
- **Stripe public business name**: the card consent text shows the account's personal name; set it to MeseroPR
  in the Stripe dashboard (Settings → Public details) before go-live.

## 5. Unblocking payments (Stripe test mode)

Everything goes in one git-ignored file, `.demo/stripe.env` (a template with `<...>` placeholders is created for
you). The demo passes those values to web and payments only; live keys (`sk_live_`, `rk_live_`, `pk_live_`) are
refused. You paste the values; they never go through chat.

1. Stripe dashboard → switch to **Test mode** (or a sandbox).
2. **Developers → API keys**: copy the *Publishable key* (`pk_test_…`) and reveal the *Secret key* (`sk_test_…`)
   into `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` and `STRIPE_SECRET_KEY`.
3. **Connect**: payouts use Express accounts, so Connect must be set up on the account in test mode
   (Connect → Get started; platform profile; in test mode no real business details are needed).
4. **Webhooks** need the Stripe CLI (`winget install Stripe.StripeCLI`, then `stripe login`). Run, and keep running:
   `stripe listen --all-snapshot --forward-to localhost:3005/api/webhooks/stripe --forward-connect-to localhost:3005/api/webhooks/stripe-connect`
   (newer CLIs require an event filter; `--all-snapshot` forwards the classic events)
   It prints one `whsec_…` signing secret; it goes in **both** `STRIPE_WEBHOOK_SECRET` and
   `STRIPE_CONNECT_WEBHOOK_SECRET`. To write it without showing it:
   `stripe listen --print-secret` gives just the secret.
5. Re-run `node scripts/demo/setup.mjs` once (it tops up the test balance with $500 of available funds for E6; it
   prints only the result, never the key), then restart the demo (`node scripts/demo/run.mjs`). Subscription price
   ids stay placeholders: the subscription is off.
6. Test data: card `4242 4242 4242 4242`, any future date, any CVC; Connect onboarding in test mode accepts the
   test values Stripe pre-fills (e.g. SSN `000-00-0000`, phone code `000000`).

## 6. Run log

### 2026-12-04 — first recorded run
Done:
- Built the demo tooling: `QSTASH_URL` setting, local QStash relay, `setup.mjs`, `run.mjs`, event backfill for the
  seed, `workers.mjs` (worker profiles and shared availability).
- Walked A1–A2, B1–B3, B9, B11, B13–B14, C1–C2. Events flowed between all six services (relay log, all 200).
- Fixed: the public header always said "Iniciar sesión"; it now shows "Mi cuenta" and "Cerrar sesión". Added a
  sign-out button (the app had none) to the dashboard header too.
- Added the Pueblos map to the profile (US Census cartographic boundaries, public domain, 55 KB of SVG paths).
- Found: no screen to create positions → planned M10 (T1000–T1002, matrix row E33) and added to GitHub Project 1.
  For the run, positions Mesero, Bartender and Cocinero were created for La Placita through the workforce API.

Still to do for full coverage:
- ~~M10~~ done (T1000–T1002 merged 2026-12-04).
- Weekly schedule week view (decision in §4, then a card).
- ~~Stripe test keys~~ → B17, C3, E1, E3 done.
- ~~M11~~ done 2026-12-04 (T1100–T1105): to demo — applicant card with photo, "Usar mi foto de Google", logo/photo uploads, Pago automático on Pagos.
- Every ⬜ row above.

### 2026-12-04 — Stripe dry run (no recording)
- Keys in; `stripe listen --all-snapshot` forwarding both webhook routes (all 200).
- Found and fixed: Stripe refused `type: 'express'` accounts (platform is not the losses collector) and
  transfers-only accounts. Worker accounts now use controller properties (Express dashboard, Stripe-hosted
  onboarding, Stripe liable for negative balances) with card_payments + transfers; go-live G6 item added.
- Sofía onboarded in Stripe test mode; applied; Carmen accepted; Carmen saved test card 4242; a 3:45 PM test gig
  was completed and charged $16.00; transfer to Sofía; ledger balanced.
- Decisions (you): owners see applicant name, rating, positions and photo; "Usar mi foto de Google" opt-in;
  restaurant logos on gig cards; uploads as a separate card → M11.

### 2026-12-05 — full recorded run (A–F)
- All sections recorded. E3 (Confirmar horas, $4.00 Pagado), E5 (Pago automático badge) and E6 (card 0341 → "Falló",
  owner SMS "No pudimos cobrar el pago automático…") shown; ledger balanced. Gig times were moved back one hour in the
  demo DB instead of waiting for the clock (helper planned in T1305). Git Bash `date` showed UTC for
  `America/Puerto_Rico`, which first put the gigs four hours out.
- Recovery: switching back to 4242 re-charged the failed payment and lifted the posting hold (402 while held).
- Found: gig shifts missing from the week board (T1300), failed booking still "Aceptada" (T1301), no "Ver teléfono"
  for booked gig workers (T1302), worker payout after a failed charge stuck behind a replayed Stripe idempotency error
  and a generic 402 message (T1303), small polish (T1304), crowded schedule layout (T1307). Owner decision: "Trabajos
  para ti" shows gigs outside preferences, marked with the reason (T1306). Next recording: `DEMO2.md`.
