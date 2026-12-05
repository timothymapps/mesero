# MeseroPR local demo 4

The new profiles (M17): cuisine types ("Tipos de cocina"), more photos, the menu, and the "Ver detalles" sheet for
owners and workers. Setup, accounts and Stripe test mode are the same as `DEMO.md` §1, §2 and §5; this file is only the
script and its tracker. The images are generated placeholders drawn locally (no downloads, no Blob token): the demo
keeps them, and the photos anyone uploads during the demo, in `.demo/blobs/`.

Status key: ✅ shown and working · ⚠️ works with a caveat · ⛔ blocked (reason given) · ⬜ not demoed yet

**Record DEMO4 after M17 (T1700–T1702) lands.** The "if merged" part (section F) needs T1703.

---

## 1. Before recording

- `node scripts/demo/setup.mjs --reset` for a clean database. Café Mallorca is created during the demo (section A
  fills its profile), so it must be absent when setup runs; re-running setup without `--reset` would seed it. Preview
  what setup writes with `node scripts/demo/setup.mjs --dry-run` (no writes).
- Start the apps: `node scripts/demo/run.mjs`, plus `stripe listen` as in `DEMO.md` §5.
- `node scripts/demo/workers.mjs` (apps running). This one is required for this script: it saves the workers' cuisines
  and gallery photos to their profiles.
- Accounts (`DEMO.md` §2): Carmen (La Placita, +1 787-555-0002), Ana (+1 787-555-0010), José (+1 787-555-0011),
  Sofía (+1 787-555-0014). Marisol creates Café Mallorca in `DEMO2.md` §2 D (+1 787-555-0121); use her account here.
- Codes are printed in `.demo/logs/web.log` (`[dev-sms]`), as in `DEMO2.md` §1.
- Applicants may need payouts first ("Antes de aplicar, configura tus pagos", `DEMO2.md` §2 B): set them up in test
  mode before section C.

## 2. The script

### A. Marisol fills her restaurant's profile (Configuración)
Café Mallorca exists, with no cuisines and no photos yet.
1. ⬜ Configuración → **Tipos de cocina**: pick **Desayunos / café** and **Panadería y repostería** (up to 5) → Guardar.
2. ⬜ **Fotos y menú** → **Añadir foto del lugar**, twice (JPG, PNG, WebP or AVIF, up to 2 MB). A third is refused:
   "Ya tienes 2 fotos del lugar…".
3. ⬜ **Subir menú** with a menu photo. The form says not to include personal phone numbers; show it.

### B. Sofía adds cuisines and photos (Mi perfil)
Sofía starts with two cuisines and her main photo, and no extra photos.
1. ⬜ `/me/profile` → **Tipos de cocina que conoces**: add **Mexicana** (up to 5) → save. Her card shows at most two
   chips and "+N" for the rest.
2. ⬜ **Más fotos** → **Añadir foto** twice. A third is refused: "Ya tienes 2 fotos adicionales…". **Mover antes /
   Mover después** reorders them.

### C. Owner: applicants, "Ver detalles", and the decision buttons
1. ⬜ Carmen posts a gig at `/offers` as in `DEMO2.md` §2 A (Cocinero/a, tomorrow 6–10 PM, $18/h).
2. ⬜ Ana and Sofía apply with **Aplicar** (on the gig board or the gig's sheet).
3. ⬜ Carmen opens the posting's applicants and taps **Ver detalles** on the first one: the photo carousel (swipe, arrows,
   dots; "Foto 2 de 3"), the cuisine chips, "Sobre mí".
4. ⬜ **Siguiente** and **Anterior** move through the applicants, and the URL keeps the open one (`?detalle=<id>`).
   A swipe only browses; nothing is decided by swiping.
5. ⬜ Decide with the buttons: **Aceptar** on one applicant. Esc closes the sheet and returns to the same scroll position.

### D. Worker: a gig's "Ver detalles", the photos and the menu
1. ⬜ Ana, signed in, on `/gigs`: Carmen's La Placita gig → **Ver detalles**. Swipe the "Fotos del lugar" carousel (two
   photos), or use the arrows and dots.
2. ⬜ **Ver menú** opens the menu photo full size. **Acercar** / **Alejar** zoom it (two fingers on a phone).
3. ⬜ Back in the sheet: the restaurant's tip policy and description show.

### E. The public page `/r/la-placita-sj01`
1. ⬜ **Signed out**: the cuisines (Comida criolla, Comida típica) show; the place photos and the menu do not (no
   uploads to signed-out visitors), and the logo shows initials, as in `DEMO.md` §3 A.
2. ⬜ **Signed in** as Ana: the two place photos and the menu show, and the cuisines too.

### F. If merged: cuisine reasons and filters (T1703)
1. ⬜ `/for-you` as Ana: Carmen's gig shows the reason "Cocina criolla, como tu experiencia" (Ana knows Comida criolla).
2. ⬜ Gig board `/gigs`: the **Tipo de cocina** filter set to Comida criolla keeps La Placita's gigs.
3. ⬜ **Buscar personal** as Carmen: the same filter, and Ana's card shows "Conoce comida criolla".

### G. Behind the scenes (terminal)
- `node scripts/demo/setup.mjs --dry-run` lists the placeholder files and rows (before the take).
- `.demo/logs/relay.log`: `core.restaurant.updated` for La Placita carries its cuisines and photo URLs to marketplace.
- `.demo/blobs/`: the placeholders, and the photos uploaded in sections A and B (demo folder, not the Blob store).

## 3. Run log
_(empty: add a row per run, as in `DEMO.md` §6)_
