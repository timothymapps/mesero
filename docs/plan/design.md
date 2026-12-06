# Design system (M12)

> Part of `MIGRATION_PLAN.md` (M12, T1205). Source direction: `future design/`. The app wins where the two disagree.

## Brand tokens
- Source of truth: `apps/web/src/styles/tokens.ts` (hex values; `tokens.test.ts` checks every text/background pair
  reaches WCAG AA and that `global.css` mirrors them).
- `global.css` declares the same colours as shadcn/ui CSS variables (RGB channels). `tailwind.config.ts` reads them.
- Palette: canvas `#FFF7EA`, surface `#FFFFFF`, warm `#F5E9DB`, ink `#142747`, muted `#525E70`, divider `#E5D9CA`,
  control `#81766B`, flag `#BF222B` (hover `#9F1B24`), cobalt `#1D46AD` (hover `#163786`), terracotta `#C56E55`.
- Radii: 10 px controls, 16 px panels. Soft shadows. Focus: 2 px cobalt outline, 2 px offset, everywhere.

## Type
- Display (public headings): Fraunces, weight 650–700. UI: Instrument Sans (default `font-sans`). Both via
  `next/font/google` in `apps/web/src/app/layout.tsx`; fallbacks Georgia and the system sans.
- Times and counts use tabular numerals. Document language is `es-PR`.

## Components
- `apps/web/src/components/ui`: button (`primary`, `marketing`, `outline`, `danger`), input, textarea, label, select,
  checkbox, radio-group, badge, card, dialog, popover, dropdown-menu, tabs, tooltip.
- `apps/web/src/components/common`: `StatusPill` (text label always present; colour is supplementary) and `Field` (`Field.tsx`)
  (label above, help and error below, linked with `aria-describedby`).
- `packages/scheduler-ui`: colours read the same tokens; `WeekGrid` and `ShiftEditor` are the schedule surfaces.
- Public pages: `components/home` (homepage story), `components/Header`, `components/Footer`.

## StatusPill mapping
Only states the app already has. `pillStatusForShift` in `apps/web/src/components/common/StatusPill.tsx`:

| Shift state | Pill | Tokens |
| --- | --- | --- |
| OPEN (published, no assignee) | Abierto | `status.open` |
| ASSIGNED or PUBLISHED with assignee | Confirmado | `status.confirmed` |
| DRAFT (not yet published) | Pendiente | `status.pending` |
| CANCELLED | Cancelado | `status.cancelled` |

COMPLETED has no pill and returns null.

## Parallax rules (homepage)
- CSS only, `animation-timeline: view()`. No JavaScript, no scroll listeners, no snapping or pinning.
- Runs only inside `@supports (animation-timeline: view())`, `prefers-reduced-motion: no-preference` and
  `min-width: 1024px`. Anywhere else the layers are static (`transform: none`).
- Offsets: backdrop ≤ 20 px, foreground ≤ 36 px, tile ≤ 16 px. Layers overscan by 24 px; frames use `overflow: clip`
  (not `hidden`, which would create a scroll container and break the timeline).
- Enforced by `HomeStory.test.tsx` and E39 (`apps/web/tests/e2e/homepage.spec.ts`).

## Brand ornaments and arch frames (T1807)
Shared code in `apps/web/src/components/brand/`. `home/Ornaments.tsx` re-exports the tile and field, so home imports
keep working.
- `ArchFrame` (`ArchFrame.tsx`): the hero's clipping frame. One shape: `rounded-panel` (16 px) on every corner and one
  top-left arch. There is no bottom-right arch. `size`: `sm` (`rounded-tl-[2.5rem]`), `md` (`rounded-tl-[4rem]`),
  `lg` (`rounded-tl-[6rem] lg:rounded-tl-[10rem]`, the hero). It uses `overflow-clip`, never `hidden`. Size the frame
  with `className`.
- `HibiscusTile` (`HibiscusTile.tsx`): a decorative hibiscus on a cobalt tile. Size it with `className`. Use
  `tone="inverse"` on dark surfaces (`bg-ink`, such as the signed-in sidebar): the outline becomes cream.
- `TileField` (`TileField.tsx`): an azulejo pattern for backgrounds behind panels, never under text.
- Use them for photos and hero art only (the hero, and the T1808 photo carousels). Do not put them on forms, tables,
  dialogs or sheets themselves.
- Every ornament is `aria-hidden`, `focusable="false"` and never interactive. It must never cover a control, a
  carousel dot or text, and must not shift layout.
- Tests: `components/brand/brand.test.tsx` (arch classes, aria, tone) and `components/home/HomeStory.test.tsx`.

## Motion (T1810)
- Tokens are CSS variables in the `:root` block of `apps/web/src/styles/global.css` and are exposed to Tailwind in
  `apps/web/tailwind.config.ts`. They are not colours, so `tokens.ts` does not carry them.
- Durations: `fast` 120 ms (`duration-fast`), `base` 200 ms (`duration-base`), `slow` 320 ms (`duration-slow`).
- Easings (cubic-beziers from the Material 3 curves):
  - `standard` `cubic-bezier(0.2, 0, 0, 1)`: default, for anything that moves or changes in place (`ease-standard`).
  - `emphasized-in` `cubic-bezier(0.05, 0.7, 0.1, 1)`: entrances, fast start, soft settle (`ease-emphasized-in`).
  - `emphasized-out` `cubic-bezier(0.3, 0, 0.8, 0.15)`: exits, slow start, quick leave (`ease-emphasized-out`).
- Entrance animations (Tailwind keyframes, no fill mode, so the end state is the resting style):
  - `animate-fade-in`: opacity 0 to 1, `base`.
  - `animate-slide-up`: opacity plus 8 px upward, `slow`.
  - `animate-scale-in`: opacity plus scale 0.96 to 1, `base`.
- Transition presets (set property, duration and easing together; use these instead of `transition-colors` etc.):
  - `transition-motion-colors`: colour, background, border, fill and stroke, `fast`, `standard`.
  - `transition-motion-shadow`: box-shadow, `base`, `standard`.
  - `transition-motion-transform`: transform, `base`, `standard`.
- Reduced motion (one global rule, `global.css`, `prefers-reduced-motion: reduce`): every transition and animation
  finishes at 0.01 ms and runs once, so elements rest in their visible end state. `animate-fade-in` keeps a `fast`
  opacity fade; `animate-spin` keeps spinning (loading indicator). Nothing may be hidden by a skipped animation.
- Motion stays behind `prefers-reduced-motion: no-preference` for decorative movement (the homepage drift in
  `home.css`). Ornaments never take focus and never cover a control. No layout shift from an animation.
- Tailwind's `tailwindcss-animate` overlays (dialog, popover, dropdown, tooltip, sheet) keep their library timing. The
  profile sheet's open, close and step change are View Transitions (below).
- Checked by `apps/web/src/styles/motion.test.ts` (tokens, generated utilities, reduced-motion rule).

### View transitions (T1811)
- Pages: `components/Layout/PageTransition.tsx` wraps `<main>` (signed-in `AppShell` and the public layout) in React's
  `<ViewTransition key={pathname}>` per Next's `app/guides/view-transitions.md` (no config flag in this Next version).
  Old page fades out (`fast`), new page fades in and rises 8 px. The sidebar, mobile top bar and public header have
  their own `view-transition-name` and do not animate. Back/Forward, `router.refresh()` and query-only changes do not
  animate.
- "Ver detalles": `lib/view-transition.ts` calls `document.startViewTransition` (the sheet's state is in the URL, not a
  React Transition) and sets `data-detail-vt="open|close|next|previous"` on `<html>` while it runs. Open/close: slide up
  on mobile, scale + fade from `sm`. Siguiente / swipe left: the card leaves left, the next comes in from the right;
  Anterior mirrors. A `?detalle=` link opens without animation. The photo carousel is not a participant.
- No View Transitions support: instant. Reduced motion: the sheet skips the transition; `styles/view-transitions.css`
  sets every `::view-transition-*` animation to 0 s (the global rule does not match those pseudo-elements).

## Motion and ornaments: do and don't (T1814)
Examples are what the M18 cards built. The checks are in `apps/web/tests/e2e/polish-qa.spec.ts` (T1814).
- **Photos get the frame, the sheet does not.** Do: wrap photos in `ArchFrame` (`PhotoCarousel`, `size` sm/md), with a
  `HibiscusTile` on the frame's bottom-left. Don't: put an arch or a tile on the "Ver detalles" sheet
  (`ProfileSheet`), a form, a table or a dialog. The sheet is full screen on mobile and holds the buttons.
- **A tile never covers a control.** Do: keep the tile `aria-hidden`, `focusable="false"` and `pointer-events-none`;
  start the carousel dots past it (`left-14`, `sm:left-16` in `PhotoCarousel`). Don't: let a tile or a field sit over
  the arrows, the dots, Aplicar or any text.
- **Tokens only.** Do: `duration-fast|base|slow`, `ease-standard`, the `transition-motion-*` presets and
  `animate-fade-in|slide-up|scale-in`. Don't: `transition-colors`, `transition: all 300ms`, a raw hex colour or a new
  easing in a component. Grep for `transition-` and `duration-` when you add motion.
- **Reduced motion means static.** Do: keep motion behind `motion-reduce:` or `prefers-reduced-motion: no-preference`
  (the carousel slide uses `motion-reduce:transition-none`; the sheet overlay uses `motion-reduce:animate-none`; the
  view transitions are zeroed in `styles/view-transitions.css`). Content must be visible at its end state, never
  hidden behind a start state. Don't: add an animation that a reduced-motion user cannot finish. The T1814 pass
  asserts no running animation or transition on home, `/gigs` and the open sheet.
- **No animation during a drag.** Do: scheduler motion (T1813) runs only after a drop (the moved shift glides to its
  slot; new shifts and cues fade in). Don't: add a transition to a shift card, a lane or the grid while the pointer is
  down. (The frame-time check with 40+ shifts from T1813 is not part of the T1814 suite.)
- **No layout shift from motion.** Do: animate `transform` and `opacity` only. Don't: animate `width`, `height`,
  `top`, `margin` or `padding` in a way that moves neighbours. CLS is measured on `/gigs` and on the dev board after a
  week change (T1814, below 0.1).
- **Decorative only.** Do: use ornaments on photos and the hero art. Don't: give them focus, a label, or a role. The
  sheet's keyboard order is the body (the carousel sits inside it), then Aplicar, Anterior and Siguiente. The tile is
  not in it.

## Navigation (T1206)
Owner decision 2026-12-04: the signed-in sidebar is read from the table `core.nav_link`, filtered by the user's type.
The nav grants nothing: every page keeps its own `requireUser` / `requireMembership` / `requireOwner` check.

- **Types** (`apps/web/src/server/nav/links.ts`, ACTIVE memberships only, read every request, memoized per request
  with React `cache` in `server/nav/index.ts`):
  `OWNER` = OWNER or MANAGER membership (links per restaurant); `EMPLOYEE` = STAFF membership; `WORKER` = has a
  worker profile, or has no OWNER/MANAGER membership (new users still reach Mi perfil to create one); `ANY` =
  everyone signed in. "Has a worker profile" is a row in `core.worker_profile_ref` (T1208): the profile lives in
  Marketplace, which emits `marketplace.profile.updated` (ids and flags only, Core only) on every save, and Core's
  events consumer upserts the row, so the layout never calls Marketplace.
- **Groups**: general (ANY and global owner links), "Mi restaurante: <nombre>" per owned/managed restaurant, and
  "Mi trabajo" (EMPLOYEE + WORKER, each href once). With several restaurants, AppShell shows only the one in the URL
  (a layout cannot read its child segments' params, so it reads `usePathname()` and picks among the groups the
  server sent); with none in the URL it shows each under its name. The current link is the longest matching href.
- **Add a link** = insert a row (a migration for defaults, so deploys never depend on a seed):
  `audience`, `scope` (`GLOBAL`, or `RESTAURANT` with `{restaurantId}` in `href`, OWNER only), `label_key` (an es-PR
  key under `nav.links` in `packages/ui/src/i18n/es-PR.ts`, never free text), `href` (internal path; CHECK refuses
  `//`, schemes and backslashes), `icon` (a name from `apps/web/src/components/Layout/nav-icons.ts`; add it there
  first), `sort_order`, `enabled`, `feature_flag` (only names in `NAV_FLAGS`, e.g. `SUBSCRIPTION_REQUIRED` for
  Facturación), `owner_only` (OWNER role only, for `requireOwner` pages such as Equipo, Configuración, Facturación).
  Rows with an unknown label, icon or flag are skipped and logged once; `{restaurantId}` is only ever filled with a
  restaurant the user owns or manages.

## Deliberate differences from the drafts
- Sign-in is Google and phone OTP only. No password or email fields, no name collection (sign-up mock not followed).
- The "Busco turnos / Tengo un restaurante" choice is a routing hint after sign-in, not a sign-up form.
- The logo is a text wordmark ("Mesero" in ink, "PR" in flag red). No hibiscus or swoosh vector until one is supplied.
- The sidebar links come from `core.nav_link` per user type (T1206, below) and point only at pages that exist; the
  mock's Resumen page does not exist, so it has no link.
- Status pills map to existing states only (table above).
- "Sin asignar" is the first row of the week grid, before staff.
- Today's column is pale blue (`--status-open`) with a cobalt date chip, not the mock's accent.
- The homepage headline keeps the existing copy; only the flag-red accent word is new.
- Sample schedules appear once, on the homepage story (#que-es). They are labelled as samples and are not reused
  elsewhere.
- Tips stay outside the app; the #propinas copy says so.

## Checks
- Navigation (E40): `apps/web/src/server/nav/links.test.ts`, `links.db.test.ts`, `app/(dashboard)/layout.test.tsx`.
- Contrast pairs: `apps/web/src/styles/tokens.test.ts`.
- E39 (reduced motion, no JS, anchors, CTAs, alt text, no horizontal overflow): `apps/web/tests/e2e/homepage.spec.ts`.
- axe (WCAG 2 A/AA, serious and critical gated): `apps/web/tests/e2e/a11y.spec.ts`.
- Screenshots for owner review: `apps/web/e2e-artifacts/m12/` (git-ignored, not committed).
- M18 owner review (T1814, light): `apps/web/e2e-artifacts/m18/` (git-ignored), from `screenshots.spec.ts`.
- M18 reduced motion, keyboard-only sheet, CLS (T1814): `apps/web/tests/e2e/polish-qa.spec.ts`.
