// @vitest-environment jsdom
// T1307: the owner board's layout hooks that jsdom can see (the geometry is checked in a real browser by
// tests/e2e/schedule-layout.spec.ts). Uses the crowded dev week behind /dev/scheduler/board. Actions are mocked.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CROWDED, CROWDED_TODAY, CROWDED_WEEK_START } from '../../../app/dev/scheduler/crowded';
import { ScheduleBoard } from './ScheduleBoard';

vi.mock('./actions', () => ({
  moveShift: vi.fn(),
  resizeShift: vi.fn(),
  cancelShift: vi.fn(),
  createShift: vi.fn(),
  publishWeek: vi.fn(),
  copyPreviousWeek: vi.fn(),
}));

afterEach(cleanup);

const copy = esPR.owner.schedule;

function renderBoard() {
  return render(
    <ScheduleBoard
      restaurantId={CROWDED.restaurantId}
      weekStart={CROWDED_WEEK_START}
      initialShifts={CROWDED.shifts}
      staff={CROWDED.staff}
      positions={CROWDED.positions}
      today={CROWDED_TODAY}
      basePath="/dev/scheduler/board"
    />,
  );
}

describe('schedule layout pass (T1307)', () => {
  it('the crowded dev week has several shifts a day, long names, a person without shifts and a gig row', () => {
    const perPersonDay = new Map<string, number>();
    for (const s of CROWDED.shifts) {
      if (!s.staffId) continue;
      const key = `${s.staffId}:${s.startAt.slice(0, 10)}`;
      perPersonDay.set(key, (perPersonDay.get(key) ?? 0) + 1);
    }
    expect(Math.max(...perPersonDay.values())).toBeGreaterThanOrEqual(3);
    expect(CROWDED.shifts.some((s) => s.source === 'GIG' && !CROWDED.staff.some((p) => p.staffId === s.staffId))).toBe(true);
    expect(CROWDED.staff.some((p) => !CROWDED.shifts.some((s) => s.staffId === p.staffId))).toBe(true);
  });

  it('asks the app shell for the full content width', () => {
    const { container } = renderBoard();
    expect(container.querySelector('[data-page-width="full"]')).not.toBeNull();
  });

  it('puts the toolbar in three named groups: date navigation, filters, week actions', () => {
    renderBoard();
    const toolbar = screen.getByRole('group', { name: copy.toolbarLabel });
    const groups = [...toolbar.querySelectorAll<HTMLElement>('[data-toolbar-group]')];
    expect(groups.map((g) => g.dataset.toolbarGroup)).toEqual(['nav', 'filters', 'actions']);
    // Whole groups wrap; items inside a group stay on one line from the sm breakpoint up.
    for (const g of groups) expect(g.className).toMatch(/\bsm:flex-nowrap\b/);
    expect(toolbar.className).toMatch(/\bflex-wrap\b/);

    const filters = screen.getByRole('group', { name: copy.filtersLabel });
    expect(within(filters).getByRole('combobox', { name: copy.roleFilterLabel })).toBeInTheDocument();
    expect(within(filters).getByRole('group', { name: copy.viewLabel })).toBeInTheDocument();
    const actions = screen.getByRole('group', { name: copy.weekActionsLabel });
    expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual([
      esPR.owner.schedule.suggestWeek.button,
      copy.copyPreviousWeek,
      copy.publishWeek,
      copy.newShift,
    ]);
  });

  it('shows long duplicate names in full in the week grid, with the gig worker in the Gigs group', () => {
    renderBoard();
    const grid = screen.getByRole('grid', { name: 'Horario semanal por empleado' });
    expect(within(grid).getByRole('rowheader', { name: /María de los Ángeles Rodríguez Quiñones/ })).toBeInTheDocument();
    expect(within(grid).getByRole('rowheader', { name: /María del Carmen Rivera Santiago/ })).toBeInTheDocument();
    expect(within(grid).getByRole('rowheader', { name: /Yahaira Lebrón Cintrón/ })).toBeInTheDocument();
    expect(within(grid).getByRole('rowheader', { name: /Noemí Lebrón.*Sin puesto/ })).toBeInTheDocument();
  });
});
