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

describe('Scheduler grid rendering (T522)', () => {
  // Helper takes restaurant-local HH:mm (PR is UTC-4, so +4 h in UTC) for daytime shifts.
  const utc = (hhmm: string) => `${String(Number(hhmm.slice(0, 2)) + 4).padStart(2, '0')}${hhmm.slice(2)}`;
  const day = (date: string, start: string, end: string, over: Partial<SchedulerShift> = {}): SchedulerShift => ({
    id: `${date}-${start}`,
    resourceId: 'p0',
    start: `${date}T${utc(start)}:00Z`,
    end: `${date}T${utc(end)}:00Z`,
    label: 'Mesero',
    tone: 'default',
    version: 1,
    ...over,
  });

  it('groups people by `group` in first-seen order; ungrouped people go to "Sin puesto" in place', () => {
    const resources: SchedulerResource[] = [
      { id: 'a', label: 'Ana', group: 'Cocina' },
      { id: 'b', label: 'Beto' },
      { id: 'c', label: 'Carla', group: 'Barra' },
      { id: 'd', label: 'Dani', group: 'Cocina' },
    ];
    render(<Scheduler {...props({ resources })} />);
    expect(screen.getAllByRole('rowgroup').map((g) => g.getAttribute('aria-label'))).toEqual(['Cocina', 'Sin puesto', 'Barra']);
    const cocina = screen.getAllByRole('rowgroup')[0]!;
    expect(within(cocina).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Ana', 'Dani']);
  });

  it('"Turnos abiertos" is the first row even with no open shifts', () => {
    render(<Scheduler {...props({ resources: [{ id: 'p0', label: 'Ana' }] })} />);
    const rows = screen.getAllByRole('row');
    expect(rows[0]).toHaveClass('msu-header');
    expect(rows[1]).toHaveAttribute('data-row', '__open__');
    expect(within(rows[1]!).getByRole('rowheader')).toHaveTextContent('Turnos abiertos');
  });

  it('shows per-resource totals in the row header and host day totals in the column headers', () => {
    render(
      <Scheduler
        {...props({
          resources: [{ id: 'p0', label: 'Ana' }, { id: 'p1', label: 'Luis' }],
          dayTotals: { '2027-03-01': '8 h' },
          resourceTotals: { p1: '12 h' },
        })}
      />,
    );
    const anaRow = document.querySelector('[data-row="p0"]')!;
    const luisRow = document.querySelector('[data-row="p1"]')!;
    expect(anaRow.querySelector('.msu-total')).toBeNull();
    expect(luisRow.querySelector('.msu-total')).toHaveTextContent('12 h');
    const monday = screen.getByRole('columnheader', { name: /^lun 01/ });
    expect(monday).toHaveTextContent('8 h');
  });

  it('shows a visible tone tag for every non-default tone', () => {
    const shifts: SchedulerShift[] = [
      day('2027-03-01', '10:00', '14:00', { id: 'g', tone: 'gig' }),
      day('2027-03-01', '14:00', '18:00', { id: 'd', tone: 'draft', resourceId: 'p1' }),
      day('2027-03-01', '16:00', '20:00', { id: 'c', tone: 'conflict', resourceId: 'p2' }),
      day('2027-03-01', '10:00', '12:00', { id: 'x', tone: 'cancelled', resourceId: 'p3' }),
      day('2027-03-01', '12:00', '14:00', { id: 'o', tone: 'open', resourceId: null }),
    ];
    const resources = ['p0', 'p1', 'p2', 'p3'].map((id) => ({ id, label: id }));
    render(<Scheduler {...props({ resources, shifts })} />);
    const tags = [...document.querySelectorAll('.msu-tag')].map((t) => t.textContent);
    expect(tags.sort()).toEqual(['abierto', 'borrador', 'cancelado', 'conflicto', 'gig']);
  });

  it('puts the host conflict reason in the title and the accessible name', () => {
    const conflict = day('2027-03-01', '10:00', '14:00', {
      id: 'c',
      tone: 'conflict',
      meta: { conflictReason: 'Se superpone con Barra 12:00' },
    });
    render(<Scheduler {...props({ resources: [{ id: 'p0', label: 'Ana' }], shifts: [conflict] })} />);
    const btn = screen.getByRole('button', { name: /motivo: Se superpone con Barra 12:00$/ });
    expect(btn).toHaveAttribute('title', 'Se superpone con Barra 12:00');
    expect(btn).toHaveAttribute('aria-label', 'Mesero, lun 10:00–14:00, Ana, conflicto, motivo: Se superpone con Barra 12:00');
  });

  it('marks readOnly shifts with aria-readonly on the cell, a data attribute, a visible tag and a lighter class', () => {
    const ro = day('2027-03-01', '10:00', '14:00', { id: 'ro', readOnly: true });
    render(<Scheduler {...props({ resources: [{ id: 'p0', label: 'Ana' }], shifts: [ro] })} />);
    const btn = screen.getByRole('button', { name: 'Mesero, lun 10:00–14:00, Ana, solo lectura' });
    expect(btn).toHaveAttribute('data-readonly', 'true');
    expect(btn).toHaveClass('msu-readonly');
    expect(btn.parentElement).toHaveAttribute('aria-readonly', 'true');
    expect(btn).toHaveTextContent('solo lectura');
  });

  it('renders an hour ruler every 2 clock hours of the window, in the restaurant zone', () => {
    render(<Scheduler {...props({ view: 'day', date: '2027-03-01', resources: [] })} />);
    const ruler = document.querySelector('.msu-ruler')!;
    const labels = [...ruler.querySelectorAll('.msu-tick')].map((t) => t.textContent);
    expect(labels).toEqual(['06:00', '08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00', '00:00']);
  });

  it('day view shows a single day column and shifts span the full width', () => {
    const shift = day('2027-03-01', '10:00', '14:00', { id: 'dv' });
    render(<Scheduler {...props({ view: 'day', date: '2027-03-01', resources: [{ id: 'p0', label: 'Ana' }], shifts: [shift] })} />);
    expect(screen.getAllByRole('columnheader')).toHaveLength(2); // Empleado + one day
    const btn = screen.getByRole('button', { name: /Mesero, lun 10:00–14:00, Ana/ });
    // 10:00–14:00 inside the 06:00–02:00 window (20 h): starts 4 h in, lasts 4 h.
    expect(parseFloat(btn.style.width)).toBeCloseTo(20, 3);
    expect(parseFloat(btn.style.left)).toBeCloseTo(20, 3);
  });

  it('week view shows seven day columns', () => {
    render(<Scheduler {...props({ resources: [] })} />);
    expect(screen.getAllByRole('columnheader')).toHaveLength(8);
  });

  it('sets aria-busy on the grid while busy', () => {
    const { rerender } = render(<Scheduler {...props({ busy: true })} />);
    expect(screen.getByRole('grid')).toHaveAttribute('aria-busy', 'true');
    rerender(<Scheduler {...props({ busy: false })} />);
    expect(screen.getByRole('grid')).not.toHaveAttribute('aria-busy');
  });
});
