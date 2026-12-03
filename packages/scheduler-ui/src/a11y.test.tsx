// @vitest-environment jsdom
// Accessibility check: axe-core over the rendered grid. Structure, names and ARIA attributes are all checked.
// The color-contrast rule is disabled because jsdom cannot compute colours or real backgrounds; contrast is
// verified by the palette choices in styles.css (WCAG AA, >= 4.5:1 for text) rather than by this test.
import { cleanup, render } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { Scheduler } from './Scheduler';
import type { SchedulerProps, SchedulerShift } from './types';

afterEach(cleanup);

const noop = async () => undefined;
const base: SchedulerProps = {
  timezone: 'America/Puerto_Rico',
  view: 'week',
  date: '2027-03-04',
  resources: [
    { id: 'p0', label: 'Ana', group: 'Meseros' },
    { id: 'p1', label: 'Luis', group: 'Cocina' },
    { id: 'p2', label: 'Marta' },
  ],
  shifts: [],
  onCreate: noop,
  onMove: noop,
  onResize: noop,
  onSelect: () => undefined,
  dayTotals: { '2027-03-01': '8 h' },
  resourceTotals: { p0: '16 h' },
};

const shifts: SchedulerShift[] = [
  { id: 'def', resourceId: 'p0', start: '2027-03-01T14:00:00Z', end: '2027-03-01T18:00:00Z', label: 'Mesero', tone: 'default', version: 1 },
  { id: 'gig', resourceId: 'p1', start: '2027-03-01T18:00:00Z', end: '2027-03-01T22:00:00Z', label: 'Cocina', tone: 'gig', version: 1 },
  { id: 'open', resourceId: null, start: '2027-03-02T14:00:00Z', end: '2027-03-02T18:00:00Z', label: 'Barra', tone: 'open', version: 1 },
  { id: 'draft', resourceId: 'p2', start: '2027-03-02T14:00:00Z', end: '2027-03-02T18:00:00Z', label: 'Anfitrión', tone: 'draft', version: 1 },
  {
    id: 'conflict',
    resourceId: 'p2',
    start: '2027-03-03T14:00:00Z',
    end: '2027-03-03T18:00:00Z',
    label: 'Mesero',
    tone: 'conflict',
    version: 1,
    meta: { conflictReason: 'Se superpone con un turno publicado' },
  },
  { id: 'cancelled', resourceId: 'p0', start: '2027-03-04T14:00:00Z', end: '2027-03-04T18:00:00Z', label: 'Mesero', tone: 'cancelled', version: 1 },
  // Overnight: 22:00 local to 06:00 local next day, split at the window edge (00:00 boundary is inside the window).
  { id: 'night', resourceId: 'p1', start: '2027-03-05T02:00:00Z', end: '2027-03-05T10:00:00Z', label: 'Barra', tone: 'default', version: 1 },
  { id: 'readonly', resourceId: 'p0', start: '2027-03-06T14:00:00Z', end: '2027-03-06T18:00:00Z', label: 'Mesero', tone: 'default', readOnly: true, version: 1 },
];

describe('Scheduler accessibility (axe-core)', () => {
  it('has no axe violations with every tone, an open shift, an overnight shift and a readOnly shift', async () => {
    const { container } = render(<Scheduler {...base} shifts={shifts} busy={false} />);
    const results = await axe.run(container, {
      // jsdom cannot compute colours or real backgrounds, so this one rule would only produce false results.
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it('has no axe violations in the day view', async () => {
    const { container } = render(<Scheduler {...base} view="day" date="2027-03-01" shifts={shifts} />);
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it('has no axe violations with the keyboard help text, the live region and a focused shift (T524)', async () => {
    const { container } = render(<Scheduler {...base} shifts={shifts} />);
    const focused = container.querySelector<HTMLElement>('[data-shift="def"]')!;
    focused.focus();
    const grid = container.querySelector('[role="grid"]')!;
    const help = container.ownerDocument.getElementById(grid.getAttribute('aria-describedby') ?? '');
    expect(help).not.toBeNull();
    expect(container.querySelector('.msu-sr-only[role="status"][aria-live="polite"]')).not.toBeNull();
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it('exactly one tab stop among the shifts, on the first shift in visual order (open row)', () => {
    const { container } = render(<Scheduler {...base} shifts={shifts} />);
    const stops = container.querySelectorAll('[data-shift][tabindex="0"]');
    expect(stops).toHaveLength(1);
    expect(stops[0]!.getAttribute('data-shift')).toBe('open');
  });
});
