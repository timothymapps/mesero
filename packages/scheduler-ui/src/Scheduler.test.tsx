// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scheduler } from './Scheduler';
import type { SchedulerProps, SchedulerResource, SchedulerShift } from './types';

afterEach(cleanup);

const noop = async () => undefined;
function props(over: Partial<SchedulerProps> = {}): SchedulerProps {
  return {
    timezone: 'America/Puerto_Rico',
    view: 'week',
    date: '2027-03-04',
    resources: [],
    shifts: [],
    onCreate: noop,
    onMove: noop,
    onResize: noop,
    onSelect: () => undefined,
    ...over,
  };
}

function fixtures(people = 60, shifts = 200) {
  const groups = ['Meseros', 'Cocina', 'Barra', 'Anfitriones'];
  const resources: SchedulerResource[] = Array.from({ length: people }, (_, i) => ({
    id: `p${i}`,
    label: `Persona ${i}`,
    group: groups[i % groups.length]!,
  }));
  const list: SchedulerShift[] = Array.from({ length: shifts }, (_, i) => {
    const day = 1 + (i % 7);
    const startHour = 10 + (i % 3) * 4; // 14:00Z, 18:00Z, 22:00Z (10:00, 14:00, 18:00 local)
    const start = `2027-03-0${day}T${String(startHour + 4).padStart(2, '0')}:00:00Z`;
    const end = new Date(Date.parse(start) + 6 * 3_600_000).toISOString();
    return {
      id: `s${i}`,
      resourceId: i % 10 === 0 ? null : `p${i % people}`,
      start,
      end,
      label: 'Mesero',
      tone: i % 10 === 0 ? 'open' : 'default',
      version: 1,
    };
  });
  return { resources, shifts: list };
}

describe('Scheduler prototype', () => {
  it('renders 60 staff × 7 days × 200 shifts quickly (jsdom smoke budget)', () => {
    const f = fixtures();
    const t0 = performance.now();
    render(<Scheduler {...props(f)} />);
    const ms = performance.now() - t0;
    expect(screen.getAllByRole('row')).toHaveLength(1 + 1 + 60); // header + open + people
    expect(document.querySelectorAll('[data-shift]').length).toBeGreaterThanOrEqual(200);
    expect(ms).toBeLessThan(2_000);
  });

  it('grid roles, "Turnos abiertos" first, groups as rowgroups, an accessible name per shift', () => {
    const f = fixtures(8, 20);
    render(<Scheduler {...props(f)} />);
    expect(screen.getByRole('grid')).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    expect(within(rows[1]!).getByRole('rowheader')).toHaveTextContent('Turnos abiertos');
    expect(screen.getAllByRole('rowgroup').map((g) => g.getAttribute('aria-label'))).toEqual(['Meseros', 'Cocina', 'Barra', 'Anfitriones']);
    const open = screen.getAllByRole('button', { name: /Turnos abiertos, abierto$/ });
    expect(open.length).toBeGreaterThan(0);
  });

  it('places an overnight shift (18:00–02:00) in its day, ending at the window edge, named in local time', () => {
    const shift: SchedulerShift = {
      id: 'x',
      resourceId: 'p0',
      start: '2027-03-05T22:00:00Z',
      end: '2027-03-06T06:00:00Z',
      label: 'Barra',
      tone: 'default',
      version: 1,
    };
    render(<Scheduler {...props({ resources: [{ id: 'p0', label: 'Ana' }], shifts: [shift] })} />);
    const btn = screen.getByRole('button', { name: 'Barra, vie 18:00–02:00, Ana' });
    const left = parseFloat(btn.style.left);
    const width = parseFloat(btn.style.width);
    expect(left).toBeCloseTo(((4 + 12 / 20) / 7) * 100, 3);
    expect(left + width).toBeCloseTo((5 / 7) * 100, 3);
  });

  it('selecting a shift calls onSelect; host totals appear in the header cells', async () => {
    const onSelect = vi.fn();
    const shift: SchedulerShift = { id: 'k', resourceId: 'p0', start: '2027-03-01T14:00:00Z', end: '2027-03-01T18:00:00Z', label: 'Cocina', tone: 'gig', version: 3 };
    render(
      <Scheduler
        {...props({
          resources: [{ id: 'p0', label: 'Ana' }],
          shifts: [shift],
          onSelect,
          dayTotals: { '2027-03-01': '4 h' },
          resourceTotals: { p0: '4 h' },
        })}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Cocina, lun 10:00–14:00, Ana, gig$/ }));
    expect(onSelect).toHaveBeenCalledWith('k');
    expect(screen.getAllByText('4 h')).toHaveLength(2);
  });

  it("stacks a person's overlapping blocks in sub-lanes", () => {
    const base = { resourceId: 'p0', label: 'A', version: 1 } as const;
    render(
      <Scheduler
        {...props({
          resources: [{ id: 'p0', label: 'Ana' }],
          shifts: [
            { ...base, id: 'a', start: '2027-03-01T14:00:00Z', end: '2027-03-01T18:00:00Z', tone: 'default' },
            { ...base, id: 'b', start: '2027-03-01T16:00:00Z', end: '2027-03-01T20:00:00Z', tone: 'draft' },
          ],
        })}
      />,
    );
    const lanes = [...document.querySelectorAll<HTMLElement>('[data-shift]')].map((el) => el.style.getPropertyValue('--msu-lane'));
    expect(lanes.sort()).toEqual(['0', '1']);
  });
});
