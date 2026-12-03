# T520 decision: build the scheduler in-house (2026-12-03)

**Decision:** keep the in-house path (`packages/scheduler-ui`). The `react-big-schedule` fallback is not needed.

## What the spike proved
- **Props contract frozen** in `packages/scheduler-ui/src/types.ts` (as in `scheduler.md`, plus two optional host-supplied fields, `dayTotals` and `resourceTotals`, for acceptance item 7). Changing it now needs an orchestrator decision.
- **Time math** (`time.ts`, `@date-fns/tz`) always uses the restaurant zone, never the browser's. Tests cover PR (UTC-4), Tokyo, and a New York DST day (23 h). Overnight 18:00–02:00 stays in one day window; 22:00–07:00 splits at the window edges with clipped markers.
- **Rendering:** CSS Grid rows with percentage-positioned shift buttons; rows are memoised per person; overlapping blocks of one person stack in sub-lanes. Rendering 60 staff × 7 days × 200 shifts stays under the jsdom smoke budget. ARIA: `grid`/`row`/`rowgroup`/`rowheader`/`gridcell`, plus an accessible Spanish name per shift.
- **Spanish strings** live in `strings.ts`; there is no inline UI text.
- **Size:** about 3.7 KB gzipped (minified ESM, React external). The budget is 60 KB.

## Still open (assigned to later cards; none needs the fallback)
- Drag/resize/create with `@dnd-kit/core`, keyboard moves, optimistic update + rollback: T522–T523.
- "Turnos abiertos" drag-assign/unassign and the conflict tooltip: T523–T524.
- Agenda view below 768 px, touch long-press, print: T524–T525.
- Real-browser latency check (< 100 ms) and drag e2e in Playwright on `/dev/scheduler`: T526–T527.
