# Scheduler UI (replaces Mobiscroll)

> Part of `MIGRATION_PLAN.md`. Mobiscroll's licence has expired, so the scheduler is rebuilt. This file is the spec for tasks T520–T527.

## What the old component did (must be kept)
From `src/components/Mobiscroll/ShiftScheduler/index.tsx` (fixtures only, never wired to the database):
- A **resource timeline**: one row per employee, grouped by position/role, time on the horizontal axis.
- Shifts as coloured blocks (colour by position or status). Create, move, resize, delete.
- Week and day views; a header with totals; an "open shift" concept.

## Decision
**Build it in-house** as `packages/scheduler-ui` (React + CSS Grid + `@dnd-kit/core`, MIT) instead of buying another licence.

Why:
- The feature is bounded (rows × time, drag, resize, create). Our hard problems (overlap, double-booking, reservations) live in the **server**, not the widget.
- Every mature resource-timeline widget found in a 2026 search is either paid or has its own licence risk: FullCalendar's timeline and MUI X's timeline sit in paid Premium tiers; Bryntum is commercial. Free options exist (`react-big-schedule`, MIT, community-maintained; DayPilot Lite, Apache-2.0) but are thinner or fork-prone.
- An expired licence just broke this project once. Owning the widget removes that dependency.

**Escape hatch (T520 decides):** the first task is a timeboxed spike (≤ 2 working days of agent time). If the spike cannot reach the acceptance list below, fall back to `react-big-schedule` (MIT) wrapped behind the same adapter, after checking its last release date and open-issue health. The **adapter and the props contract below do not change** either way, so the rest of the app is unaffected.

## Props contract (stable; implemented by `packages/scheduler-ui`)
```ts
type SchedulerResource = { id: string; label: string; group?: string; avatarUrl?: string }
type SchedulerShift = {
  id: string
  resourceId: string | null        // null => open shift (shown in the "Turnos abiertos" row)
  start: string; end: string       // ISO UTC
  label: string
  tone: 'default' | 'gig' | 'open' | 'draft' | 'conflict' | 'cancelled'
  readOnly?: boolean
  version: number
  meta?: Record<string, unknown>
}
type SchedulerProps = {
  timezone: string                  // restaurant IANA zone, e.g. "America/Puerto_Rico"
  view: 'day' | 'week'
  date: string                      // anchor date
  resources: SchedulerResource[]
  shifts: SchedulerShift[]
  snapMinutes?: 15 | 30             // default 15
  dayStartHour?: number; dayEndHour?: number   // visible window, default 6..26 (overnight service)
  onCreate(input: { resourceId: string|null; start: string; end: string }): Promise<void>
  onMove(input: { id: string; version: number; resourceId: string|null; start: string; end: string }): Promise<void>
  onResize(input: { id: string; version: number; start: string; end: string }): Promise<void>
  onSelect(id: string): void
  onDelete?(id: string): Promise<void>
  renderShift?(s: SchedulerShift): React.ReactNode
  busy?: boolean
  locale?: 'es-PR'
}
```
Handlers return promises: the widget shows the change **optimistically**, and **rolls back** if the promise rejects (the host shows the Spanish error: overlap, occupied, version conflict).

## Acceptance list (spike and final)
1. Renders 60 staff × 7 days × ~200 shifts without jank (< 100 ms interaction latency on a mid-range laptop).
2. Drag to move across time and across rows; resize either edge; create by dragging on an empty cell; all snap to `snapMinutes`.
3. Keyboard: arrow keys move a focused shift by one snap, `Shift+arrows` resize, `Enter` opens, `Delete` removes; focus is visible; ARIA roles (`grid`, `row`, `gridcell`) and an accessible name per shift.
4. Overnight shifts (e.g., 18:00–02:00) render correctly across midnight; time-zone handled by restaurant zone (no DST in PR, but the code must use the zone, not the browser's).
5. "Turnos abiertos" row at the top; dragging a shift onto it unassigns, dragging an open shift onto a person assigns.
6. Conflict tone: a shift marked `conflict` is outlined and a tooltip shows the reason supplied by the host.
7. Day totals and per-person weekly hours shown in the header cells (values come from props/host; the widget does not compute pay).
8. Mobile: below 768 px it switches to an agenda list grouped by day (no drag; tap to edit).
9. Touch drag works (long-press to start) without blocking page scroll.
10. Print-friendly CSS for a weekly schedule (owners post it on the wall).
11. No dependency on a paid licence; bundle ≤ 60 KB gzipped for the widget itself.
12. Storybook-less: a `/dev/scheduler` page in `apps/web` (dev only) with fixtures for manual testing; Vitest + Testing Library for logic; Playwright for the drag interactions.

## Implementation notes
- Layout: CSS Grid; columns = `(dayEnd-dayStart) * 60 / snapMinutes` per day; each resource row is a grid row; a shift is an absolutely positioned child of its row, sized by percentage.
- Time math in one module (`time.ts`) using `date-fns` + `@date-fns/tz`; everything else receives plain numbers (minutes from view start).
- DnD: `@dnd-kit/core` pointer + keyboard sensors; custom collision detection by row (y) and snapped time (x).
- Overlap *display* (two blocks at the same time for different people is fine; for the same person it is blocked by the server). For visual overlap of a person's own blocks (e.g., a draft overlapping a published shift), stack them in sub-lanes.
- Adapter (`apps/web/src/components/schedule/adapter.ts`): `ShiftDto/StaffDto → SchedulerShift/SchedulerResource` and back. Unit-tested.
- All user-visible strings come from a Spanish dictionary (`es-PR`); no hard-coded English.
