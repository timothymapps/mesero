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
