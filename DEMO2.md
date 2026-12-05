# MeseroPR local demo 2

The second recording: a new worker building a profile and seeing how it shapes "Trabajos para ti", a new owner
creating a restaurant from scratch, and the fixes from the first full run (M13, T1300–T1306). Setup, accounts and
Stripe test mode are the same as `DEMO.md` §1, §2 and §5; this file is only the script and its tracker.

Status key: ✅ shown and working · ⚠️ works with a caveat · ⛔ blocked (reason given) · ⬜ not demoed yet

**Record DEMO2 after M13 lands.** Steps marked (T13xx) depend on that card.

---

## 1. Before recording

- `node scripts/demo/setup.mjs --reset` for a clean database (the first run left extra gigs and a held payout).
- Start the apps: `node scripts/demo/run.mjs`, plus `stripe listen` as in `DEMO.md` §5.
- Puerto Rico time: `node -e "console.log(new Date().toLocaleTimeString('es-PR',{timeZone:'America/Puerto_Rico'}))"`.
  Git Bash `date` has no `America/Puerto_Rico` zone and silently shows UTC.
- Time-based steps (mark worked, auto-pay) use `node scripts/demo/shift-gig.mjs --minutes -60` (add `--shift <id>` or
  `--from HH:MM` to pick the gig; `--dry-run` to preview) to move a gig back in time instead of waiting for the clock
  (T1305; DEMO.md §1).
- New accounts use fictional 555-01xx numbers: worker **Luis** `+1 787-555-0120`, owner **Marisol** `+1 787-555-0121`.
  Codes are printed in `.demo/logs/web.log` (`[dev-sms]`).

## 2. The script

### A. Carmen posts gigs that test each preference
Signed in as Carmen (La Placita, San Juan), `/offers/<id>`, all for tomorrow:

| # | Gig | Made to test |
|---|-----|--------------|
| 1 | Bartender, 6–10 PM, $18/h | Inside every preference: matches |
| 2 | Cocinero/a, 6–10 PM, $18/h | Position not in Luis's puestos |
| 3 | Mesero/a, 11 AM–3 PM, $12/h | Below Luis's minimum pay |
| 4 | Mesero/a, 12–10 PM (10 h), $16/h | Over Luis's weekly hours cap |

1. ⬜ The four gigs appear on `/gigs` (public board).

### B. New worker: Luis builds a profile
1. ⬜ `/login` → "Busco turnos" → accept terms → phone `+1 787-555-0120` → code. Lands on the gigs board.
2. ⬜ Sidebar shows **Mi trabajo** (new user without an owner membership → worker links, T1206/T1208).
3. ⬜ `/me/profile`:
   - **Foto de perfil**: upload a photo (private Blob; only restaurants with a relationship see it).
   - **Sobre mí**: e.g. "Bartender y mesero con 3 años en Condado. Rápido en barra, bilingüe." (1000-char limit shown.)
   - **Puestos**: Bartender, Mesero/a.
   - **Pueblos donde trabajas**: San Juan, Carolina (empty would mean "any town").
   - **Preferencias**: preferred days (Fri–Sun), times (dinner, late), tip policy (pozo común), minimum pay $15/h,
     shift length limits.
   - **Máximo de horas por semana**: 8.
   - Save. Core records the profile (`marketplace.profile.updated` → `core.worker_profile_ref`, relay log).
4. ⬜ `/me/availability`: Fri–Sun 4 PM–midnight; optionally share with La Placita.

### C. How the profile shapes "Trabajos para ti" (T1306)
1. ⬜ `/for-you` ("Trabajos para ti"): gig 1 on top, inside preferences, with its reasons (preferred day, preferred
   time, pays above your minimum, preferred town).
2. ⬜ Gigs 2–4 are **shown, not hidden**, under "Fuera de tus preferencias", each with its reason:
   - #2 "Cocinero/a no es uno de tus puestos"
   - #3 "Paga $12.00/h; tu mínimo es $15.00/h"
   - #4 "10 h; tu máximo semanal es 8 h"
3. ⬜ Change one preference live and reload: add Cocinero/a to Puestos → #2 moves up into the matches. Lower the
   minimum to $12 → #3 moves up.
4. ⬜ Optional filter "Solo dentro de mis preferencias" hides the flagged gigs.

### D. New owner: Marisol creates a restaurant
1. ⬜ Sign out; `/login` → "Tengo un restaurante" → phone `+1 787-555-0121` → code. Lands on `/restaurants`
   (empty: "Crear restaurante").
2. ⬜ **Crear restaurante**: name "Café Mallorca", municipio **Ponce**, "Ubicación (privada)": a full address with a PR ZIP (e.g. 007xx) or a pin ("Usar mi ubicación actual" or pasted coordinates; T1500 requires one), description, tip policy
   (individuales) with a public note, "Publicar en el tablero de gigs". Owner membership created (`core.membership.activated`
   with role OWNER reaches Notifications, E37).
3. ⬜ The sidebar switches to **Mi restaurante: Café Mallorca**.
4. ⬜ Settings: upload a logo; public page `/r/<slug>` shows it and the tip policy.
5. ⬜ Puestos: "Agregar puestos comunes", then one custom position.
6. ⬜ Pagos: add the test card 4242 (Stripe Elements; card data goes to Stripe only). Pago automático stays Apagado.
7. ⬜ Equipo / Invitaciones: create an invite link (shown once).
8. ⬜ Horario: empty week → "Nuevo turno" → publish.
9. ⬜ Post a gig: Bartender, tomorrow 7–11 PM, $17/h.

### E. Back to Luis: towns matter (T1306)
1. ⬜ Café Mallorca's gig shows under "Fuera de tus preferencias": "Ponce no está en tus pueblos".
2. ⬜ Add Ponce to Pueblos → it moves into the matches, with Café Mallorca's logo.
3. ⬜ Luis applies; Marisol accepts; the shift appears on her week board under **Gigs** (T1300).

### F. M13 fixes, shown in passing
1. ⬜ **Failed booking explained** (T1301): post two overlapping gigs, have Luis apply to both, accept both. The second
   reads "No se pudo asignar: la persona ya tiene un turno a esa hora", and the posting reopens.
2. ⬜ **Ver teléfono for a booked gig worker** (T1302): on Marisol's accepted booking card, logged in
   `ContactAccessLog`; gone after the grant expires.
3. ⬜ **Failed charge, then recovery** (T1303): card 4000 0000 0000 0341 + Pago automático → charge fails, owner
   SMS; posting a new gig shows "Tienes un cobro pendiente…" (402); switch back to 4242 → re-charged, hold lifted;
   Luis's payout goes out (new transfer attempt key) and his earnings change from "En proceso" to "Pagado".
4. ⬜ **Polish** (T1304): the worker's rating card names the restaurant; owners don't see the worker sub-tabs on
   Notificaciones; "Vista por horas" readable at 1512 px.
5. ⬜ **No waiting** (T1305): `node scripts/demo/shift-gig.mjs --minutes -60` moves the gig back 60 minutes before
   "Marcar como trabajado".

### G. Behind the scenes (terminal)
- Relay log: `marketplace.profile.updated`, `core.membership.activated` (OWNER), `marketplace.match.failed`
  (`WORKER_BUSY`), `payments.charge.failed` / `succeeded`.
- Ledger balanced (`payments.ledger_entry` debits = credits) after the failed-then-recovered charge.

## 3. Run log
_(empty: add a row per run, as in `DEMO.md` §6)_

### 2026-12-05: first DEMO2 recording

A1 ✅ · B1–B4 ✅ (no profile photo) · C1–C4 ✅ · D1–D3 ✅, D4 skipped (logo), D5–D9 ✅ · E1–E3 ✅ (Luis needed
Stripe payouts set up before applying: "Antes de aplicar, configura tus pagos") · F1 ✅ · F2 ✅ · F3 ✅ (card 0341 + Pago
automático "Todos" → $68.00 "Falló", console SMS to the owner, posting blocked with "Tienes un cobro pendiente… Ir a
Pagos"; back to 4242 → re-charged, "Pagado", hold lifted; Luis paid, "Pagado" in Mis ganancias) · F4 owner tabs ✅,
rating card ✅ ("Café Mallorca · sábado, 5 de diciembre, 8:00 a. m."; first hidden because the page asked only for
COMPLETED matches and auto-pay had moved it to PAID — fixed on the spot, fix/worker-ratings-paid) · F5 ✅ (`shift-gig.mjs --shift <id> --minutes -2100`, dry run first) · G ✅ (relay log incl.
`payments.charge.failed` / `succeeded`; ledger 6 entries, debits = credits = $204.00).

Follow-ups found during the run (cards M14):
- **Availability not counted in "Trabajos para ti"** until the worker shares it with a restaurant. Luis (no team) set
  Fri–Sun 4 PM–midnight, yet the 11 AM and 12 PM gigs showed "Disponible" and no `schedule` mismatch.
  `recommendForMe` uses only *shared* availability; for the worker's own view it should use all of their availability.
- **Custom position name on the week grid**: a shift for the custom position "Barista" (type Otro) shows "Otro" on
  the chip instead of "Barista".
- **Sidebar after creating a restaurant** kept the worker menu ("Mi trabajo") until the next navigation; it should
  switch to "Mi restaurante: …" right after creation.
- **New worker applying**: the first "Aplicar" stops at "Antes de aplicar, configura tus pagos" with no link; add a
  link to Pagos (/me/payouts) and mention it on the profile/onboarding.
