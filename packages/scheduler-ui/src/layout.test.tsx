// @vitest-environment jsdom
// T1307 layout rules that jsdom can check (no layout engine here: the geometry itself is asserted in the browser by
// apps/web tests/e2e/schedule-layout.spec.ts). Covers the CSS contract in styles.css and the markup it relies on.
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Scheduler } from './Scheduler';
import { formatShortRange } from './time';
import type { SchedulerShift } from './types';
import { WeekGrid } from './week/WeekGrid';

afterEach(cleanup);

// jsdom's URL is not a file URL, so the path is built from __dirname-style parts.
const CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'styles.css'), 'utf8');

/** Declarations of the first top-level rule whose selector list is exactly `selector` (print rules come later). */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(CSS);
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1]!.replace(/\s+/g, ' ');
}

const TZ = 'America/Puerto_Rico';
const shift = (over: Partial<SchedulerShift>): SchedulerShift => ({
  id: 's1',
  resourceId: 'ana',
  start: '2026-12-07T16:45:00Z', // Mon 12:45 p.m.
  end: '2026-12-08T02:00:00Z', // 10 p.m.
  label: 'Mesero/a',
  tone: 'default',
  version: 1,
  ...over,
});
const resources = [{ id: 'ana', label: 'María de los Ángeles Rodríguez Quiñones', group: 'Mesero/a' }];

describe('week view layout (T1307)', () => {
  it('gives the seven day columns a minimum width and scrolls inside its own box', () => {
    expect(rule('.msu-week')).toMatch(/--msu-week-day-min: 9\.75rem/);
    expect(rule('.msu-week-grid')).toContain('min-width: calc(var(--msu-week-name) + 7 * var(--msu-week-day-min))');
    expect(rule('.msu-week-scroll')).toContain('overflow: auto');
    expect(rule('.msu-week-corner')).toContain('width: var(--msu-week-name)');
  });

  it('keeps the name column sticky, with name, role and hours on their own lines', () => {
    expect(rule('.msu-week-person')).toMatch(/position: sticky; left: 0;/);
    expect(rule('.msu-week-name')).toMatch(/display: block; overflow-wrap: anywhere/);
    expect(rule('.msu-week-role')).toMatch(/display: block; overflow-wrap: anywhere/);
    expect(rule('.msu-week-total')).toContain('display: block');
  });

  it('lets a chip time wrap only after the dash, and never lets a pill spill out', () => {
    expect(rule('.msu-wcard-time')).toContain('white-space: normal');
    for (const range of [
      formatShortRange('2026-12-07T16:45:00Z', '2026-12-08T02:00:00Z', TZ),
      formatShortRange('2026-12-08T02:30:00Z', '2026-12-08T06:00:00Z', TZ),
    ]) {
      // No ordinary spaces: the only break opportunity left is after the en dash.
      expect(range).not.toMatch(/ /);
      expect(range.split('–')).toHaveLength(2);
    }
    expect(rule('.msu-pill')).toMatch(/max-width: 100%; overflow: hidden; text-overflow: ellipsis/);
  });

  it('renders the role on its own line and still reads it after the name', () => {
    render(
      <WeekGrid timezone={TZ} date="2026-12-07" resources={resources} shifts={[shift({})]} onSelect={() => undefined} onCreate={() => undefined} />,
    );
    const header = screen.getByRole('rowheader', { name: /Rodríguez Quiñones\s*·\s*Mesero\/a/ });
    expect(header.querySelector('.msu-week-role')).toHaveTextContent('· Mesero/a');
    expect(screen.getByRole('grid').parentElement).toHaveClass('msu-week-scroll');
  });

  it('keeps the "Gigs" heading text in a sticky label', () => {
    expect(rule('.msu-week-group-label')).toMatch(/position: sticky/);
    render(
      <WeekGrid
        timezone={TZ}
        date="2026-12-07"
        resources={[]}
        gigs={resources}
        shifts={[shift({})]}
        onSelect={() => undefined}
        onCreate={() => undefined}
      />,
    );
    expect(screen.getByRole('rowheader', { name: 'Gigs' }).querySelector('.msu-week-group-label')).toHaveTextContent('Gigs');
  });
});

describe('hours view layout (T1307)', () => {
  const props = {
    timezone: TZ,
    view: 'week' as const,
    date: '2026-12-07',
    resources,
    shifts: [shift({})],
    dayStartHour: 6,
    dayEndHour: 26,
    onCreate: async () => undefined,
    onMove: async () => undefined,
    onResize: async () => undefined,
    onSelect: () => undefined,
  };

  it('sizes the grid from a minimum width per clock hour, inside a sideways scroll box', () => {
    render(<Scheduler {...props} />);
    const grid = screen.getByRole('grid');
    expect(grid.parentElement).toHaveClass('msu-grid-scroll');
    expect(grid.style.getPropertyValue('--msu-days')).toBe('7');
    expect(grid.style.getPropertyValue('--msu-hours')).toBe('20');
    expect(rule('.msu-grid-scroll')).toContain('overflow-x: auto');
    expect(CSS).toContain('min-width: calc(var(--msu-name) + var(--msu-days, 7) * var(--msu-hours, 20) * var(--msu-hour-min))');
  });

  it('keeps the name column sticky and lets a day header put its total below instead of running together', () => {
    expect(rule('.msu-rowheader')).toMatch(/position: sticky; left: 0;/);
    expect(rule('.msu-day')).toContain('flex-wrap: wrap');
    expect(rule('.msu-day > span')).toContain('white-space: nowrap');
  });

  it('shows the time first in a block, then the role', () => {
    render(<Scheduler {...props} />);
    const block = document.querySelector<HTMLElement>('[data-shift="s1"]')!;
    const [time, label] = [...block.children];
    expect(time).toHaveClass('msu-time');
    expect(time!.textContent).toBe(formatShortRange(props.shifts[0]!.start, props.shifts[0]!.end, TZ));
    expect(label).toHaveClass('msu-label');
    expect(within(block).getByText('Mesero/a')).toBeInTheDocument();
  });
});
