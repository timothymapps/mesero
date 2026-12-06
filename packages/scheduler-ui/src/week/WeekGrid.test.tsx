// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SchedulerResource, SchedulerShift } from '../types';
import { filterByRole, type WeekStatus } from './model';
import { WeekGrid, type WeekGridProps } from './WeekGrid';

afterEach(cleanup);

// Week of Mon 2026-12-07 to Sun 2026-12-13, Puerto Rico (UTC-4). "Today" is Friday 11.
const resources: SchedulerResource[] = [
  { id: 'ana', label: 'Ana Rivera', group: 'Mesero/a' },
  { id: 'luis', label: 'Luis Cruz', group: 'Ayudante de mesero' },
  { id: 'maria', label: 'María Soto', group: 'Lavaplatos' },
];

const s = (id: string, resourceId: string | null, start: string, end: string, extra: Partial<SchedulerShift> = {}): SchedulerShift => ({
  id,
  resourceId,
  start,
  end,
  label: 'Mesero/a',
  tone: 'default',
  version: 1,
  ...extra,
});

const shifts: SchedulerShift[] = [
  s('ana-mon', 'ana', '2026-12-07T20:00:00Z', '2026-12-08T01:00:00Z', { meta: { status: 'ASSIGNED' } }), // Mon 4–9 p.m.
  s('ana-sat', 'ana', '2026-12-12T21:00:00Z', '2026-12-13T03:00:00Z', { tone: 'draft', meta: { status: 'DRAFT' } }), // Sat 5–11 p.m.
  s('luis-thu', 'luis', '2026-12-10T19:00:00Z', '2026-12-11T00:00:00Z', { label: 'Ayudante de mesero', tone: 'cancelled', readOnly: true, meta: { status: 'CANCELLED' } }),
  s('luis-fri', 'luis', '2026-12-11T19:00:00Z', '2026-12-12T00:00:00Z', {
    label: 'Mesero/a',
    tone: 'conflict',
    meta: { status: 'ASSIGNED', conflictReason: 'Tiene otro turno' },
  }),
  s('open-wed', null, '2026-12-09T20:00:00Z', '2026-12-10T01:00:00Z', { tone: 'open', meta: { status: 'PUBLISHED' } }),
];

/** Host mapping like apps/web's pillStatusForShift: status from meta, "open" when nobody is assigned. */
const statusOf = (sh: SchedulerShift): WeekStatus | null => {
  switch (sh.meta?.status) {
    case 'CANCELLED':
      return { kind: 'cancelled', label: 'Cancelado' };
    case 'DRAFT':
      return { kind: 'pending', label: 'Pendiente' };
    default:
      return sh.resourceId === null ? { kind: 'open', label: 'Abierto' } : { kind: 'confirmed', label: 'Confirmado' };
  }
};

function setup(overrides: Partial<WeekGridProps> = {}) {
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  const props: WeekGridProps = {
    timezone: 'America/Puerto_Rico',
    date: '2026-12-09',
    today: '2026-12-11',
    resources,
    shifts,
    statusOf,
    onSelect,
    onCreate,
    dayTotals: { '2026-12-07': '5 h' },
    resourceTotals: { ana: '11 h' },
    ...overrides,
  };
  const view = render(<WeekGrid {...props} />);
  return { ...view, onSelect, onCreate, user: userEvent.setup() };
}

const grid = () => screen.getByRole('grid', { name: 'Horario semanal por empleado' });
const rowOf = (name: RegExp) => screen.getAllByRole('row').find((r) => within(r).queryByRole('rowheader', { name }))!;
const nb = (text: string | null | undefined) => (text ?? '').replaceAll(String.fromCharCode(160), ' ');

describe('WeekGrid (team-by-day week view)', () => {
  it('has a header row with the seven days and one row per person after "Sin asignar"', () => {
    setup();
    const headers = within(grid()).getAllByRole('columnheader');
    expect(headers[0]).toHaveTextContent('Empleado');
    expect(headers[1]).toHaveTextContent('5 h'); // host day total
    const label = (h: HTMLElement) => `${h.querySelector('.msu-week-dayname')?.textContent} ${h.querySelector('.msu-week-date')?.textContent}`;
    expect(headers.slice(1).map(label)).toEqual([
      'Lun 7',
      'Mar 8',
      'Mié 9',
      'Jue 10',
      'Vie 11',
      'Sáb 12',
      'Dom 13',
    ]);
    const rowHeaders = within(grid()).getAllByRole('rowheader').map((h) => h.textContent);
    expect(rowHeaders).toEqual(['Sin asignar', 'Ana R.Ana Rivera · Mesero/a, 11 h', 'Luis C.Luis Cruz · Ayudante de mesero', 'María S.María Soto · Lavaplatos']);
    // The visible short name is hidden from assistive tech; the full name is read instead.
    expect(screen.getByRole('rowheader', { name: /^Ana Rivera\s*·\s*Mesero\/a,\s*11 h$/ })).toHaveAttribute('title', 'Ana Rivera');
  });

  it('highlights today: current-date header with the cobalt chip and a tinted column', () => {
    setup();
    const today = within(grid()).getByRole('columnheader', { current: 'date' });
    expect(today).toHaveTextContent('Vie 11, hoy');
    expect(today).toHaveClass('msu-week-today');
    expect(today.querySelector('.msu-week-date')).toHaveTextContent('11');
    const todayCells = grid().querySelectorAll('td.msu-week-today');
    expect(todayCells).toHaveLength(4); // one per row
    todayCells.forEach((td) => expect(td).toHaveAttribute('data-date', '2026-12-11'));
  });

  it('has no "today" column when the week is another one', () => {
    setup({ today: '2026-12-20' });
    expect(within(grid()).queryByRole('columnheader', { current: 'date' })).toBeNull();
    expect(grid().querySelectorAll('.msu-week-today')).toHaveLength(0);
  });

  it('lists shift cards in their person/day cell: time range, then a status pill readable as text', () => {
    setup();
    const ana = rowOf(/Ana Rivera/);
    const mon = ana.querySelector('td[data-date="2026-12-07"]')!;
    const card = within(mon as HTMLElement).getByRole('button', { name: /4–9\sp\.\sm\./ });
    expect(nb(card.textContent)).toBe('4–9 p. m.Confirmado'); // role equals the row's position, so not repeated
    expect(within(card).getByText('Confirmado')).toHaveClass('msu-pill', 'msu-pill-confirmed');
    expect(card).toHaveAccessibleName(/^4–9\sp\.\sm\., Mesero\/a, Ana Rivera, lun 7, Confirmado$/);
    expect(within(ana).getByRole('button', { name: /Pendiente/ })).toHaveTextContent('Pendiente');
  });

  it('puts open shifts in "Sin asignar" with their role and the "Abierto" pill', () => {
    setup();
    const open = rowOf(/Sin asignar/);
    const card = within(open).getByRole('button', { name: /Abierto/ });
    expect(card.closest('td')).toHaveAttribute('data-date', '2026-12-09');
    expect(nb(card.textContent)).toBe('4–9 p. m.Mesero/aAbierto');
  });

  it('shows cancelled with the "Cancelado" pill and a conflict with a red border and a text label', () => {
    setup();
    const luis = rowOf(/Luis Cruz/);
    const cancelled = within(luis).getByRole('button', { name: /Cancelado/ });
    expect(cancelled).toHaveClass('msu-wcard-cancelled');
    const conflict = within(luis).getByRole('button', { name: /Conflicto/ });
    expect(conflict).toHaveClass('msu-wcard-conflict');
    expect(within(conflict).getByText('Conflicto')).toBeInTheDocument();
    expect(conflict).toHaveAccessibleName(/motivo: Tiene otro turno/);
    expect(within(conflict).getByText('Mesero/a')).toBeInTheDocument(); // differs from the row's position
  });

  it('pills are never colour-only: every card shows its status label as text', () => {
    setup();
    for (const card of grid().querySelectorAll('[data-shift]')) {
      const pill = card.querySelector('.msu-pill');
      expect(pill?.textContent).toMatch(/^(Abierto|Confirmado|Pendiente|Cancelado)$/);
    }
  });

  it('shows only the filtered role (people in that position or working it, and those shifts)', () => {
    const filtered = filterByRole(resources, shifts, 'Mesero/a');
    setup(filtered);
    const names = within(grid()).getAllByRole('rowheader').map((h) => h.getAttribute('title') ?? h.textContent);
    expect(names).toEqual(['Sin asignar', 'Ana Rivera', 'Luis Cruz']);
    expect(grid().querySelectorAll('[data-shift]')).toHaveLength(4); // ana ×2, luis conflict, open
    expect(within(grid()).queryByRole('button', { name: /Cancelado/ })).toBeNull();
  });

  it('marks the selected card with aria-current and the cobalt outline class', () => {
    setup({ selectedId: 'ana-mon' });
    const card = within(grid()).getByRole('button', { name: /lun 7, Confirmado/ });
    expect(card).toHaveAttribute('aria-current', 'true');
    expect(card).toHaveClass('msu-wcard-selected');
    expect(grid().querySelectorAll('[aria-current="true"]')).toHaveLength(1);
  });

  it('keeps one tab stop; arrows move it; Enter on an empty cell creates for that person and day', async () => {
    const { user, onCreate } = setup();
    await user.tab();
    // Default stop: "Sin asignar", today's column (empty → its add button).
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Sin asignar, vie 11');
    expect(grid().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    await user.keyboard('{ArrowDown}'); // Ana, Fri (empty)
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Ana Rivera, vie 11');
    expect(grid().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    await user.keyboard('{Enter}');
    expect(onCreate).toHaveBeenCalledWith({ resourceId: 'ana', date: '2026-12-11' });
    await user.keyboard('{Home}'); // Ana, Mon: the card comes first
    expect(document.activeElement).toHaveAttribute('data-shift', 'ana-mon');
    await user.keyboard('{ArrowUp}'); // Sin asignar, Mon: add button
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Sin asignar, lun 7');
    await user.keyboard(' ');
    expect(onCreate).toHaveBeenLastCalledWith({ resourceId: null, date: '2026-12-07' });
  });

  it('Enter on a card opens it (onSelect); down walks the cell then the next row', async () => {
    const { user, onSelect } = setup();
    await user.tab();
    await user.keyboard('{Control>}{Home}{/Control}{ArrowDown}'); // Ana, Mon card
    expect(document.activeElement).toHaveAttribute('data-shift', 'ana-mon');
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('ana-mon');
    await user.keyboard('{ArrowDown}'); // Ana, Mon add button
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Ana Rivera, lun 7');
    await user.keyboard('{ArrowDown}'); // Luis, Mon
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Luis Cruz, lun 7');
    await user.keyboard('{Control>}{End}{/Control}');
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: María Soto, dom 13');
  });

  it('a click moves the tab stop to what was clicked', async () => {
    const { user, onSelect } = setup();
    const card = within(grid()).getByRole('button', { name: /Pendiente/ });
    await user.click(card);
    expect(onSelect).toHaveBeenCalledWith('ana-sat');
    expect(card).toHaveAttribute('tabindex', '0');
    expect(grid().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });

  it('does not create while busy', async () => {
    const { user, onCreate } = setup({ busy: true });
    await user.click(within(grid()).getByRole('button', { name: 'Nuevo turno: Ana Rivera, mar 8' }));
    expect(onCreate).not.toHaveBeenCalled();
    expect(grid()).toHaveAttribute('aria-busy', 'true');
  });

  it('falls back to tone-based pills without statusOf', () => {
    setup({ statusOf: undefined });
    expect(within(grid()).getByRole('button', { name: /Abierto/ })).toBeInTheDocument();
    expect(within(grid()).getByRole('button', { name: /Pendiente/ })).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = setup({ selectedId: 'ana-mon' });
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

describe('WeekGrid: gig workers (T1300)', () => {
  const gigs: SchedulerResource[] = [{ id: 'g-sofia', label: 'Sofía T.', group: 'Mesero/a' }];
  const gigShift = s('gig-thu', 'g-sofia', '2026-12-10T21:15:00Z', '2026-12-11T02:00:00Z', { tone: 'gig', meta: { status: 'ASSIGNED', source: 'GIG' } });

  it('adds a "Gigs" group below the roster with one row per gig worker and their shift', () => {
    setup({ gigs, shifts: [...shifts, gigShift], resourceTotals: { ana: '11 h', 'g-sofia': '4 h 45 min' } });
    const groups = grid().querySelectorAll('tbody');
    expect(groups).toHaveLength(2);
    expect(groups[1]).toHaveAccessibleName('Gigs');
    const rowHeaders = within(grid()).getAllByRole('rowheader').map((h) => h.textContent);
    expect(rowHeaders.slice(-2)).toEqual(['Gigs', 'Sofía T. · Mesero/a, 4 h 45 min']);
    const sofia = rowOf(/Sofía T\./);
    expect(sofia).toHaveClass('msu-week-gig');
    const card = within(sofia).getByRole('button', { name: /Sofía T\., jue 10, Confirmado/ });
    expect(card.closest('td')).toHaveAttribute('data-date', '2026-12-10');
  });

  it('has no "Gigs" group when the week has no gig workers', () => {
    setup();
    expect(grid().querySelectorAll('tbody')).toHaveLength(1);
    expect(within(grid()).queryByRole('rowheader', { name: 'Gigs' })).toBeNull();
  });

  it('gig cells have no add button, only a locked stop that keeps the keyboard walk going', async () => {
    const { user, onCreate, onSelect } = setup({ gigs, shifts: [...shifts, gigShift], today: '2026-12-10' });
    const sofia = rowOf(/Sofía T\./);
    expect(within(sofia).queryByRole('button', { name: /^Nuevo turno/ })).toBeNull();
    const locked = within(sofia).getByRole('button', { name: 'Sofía T., jue 10: solo trabaja el turno de gig que aceptó' });
    expect(locked).toHaveAttribute('aria-disabled', 'true');
    await user.click(locked);
    expect(onCreate).not.toHaveBeenCalled();

    // From María's Thursday add button, down reaches Sofía's gig card, then her locked stop; up goes back.
    within(rowOf(/María Soto/)).getByRole('button', { name: 'Nuevo turno: María Soto, jue 10' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveAccessibleName(/Sofía T\., jue 10, Confirmado/);
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('gig-thu');
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(locked);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: María Soto, jue 10');
    expect(grid().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });

  it('has no axe violations with the Gigs group', async () => {
    const { container } = setup({ gigs, shifts: [...shifts, gigShift] });
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});

describe('WeekGrid availability cues (T1600)', () => {
  const cellNotes: WeekGridProps['cellNotes'] = {
    ana: {
      '2026-12-07': { available: true, text: 'Disponible 4:00–12:00 a. m.' },
      '2026-12-08': { available: false, text: 'No disponible' },
    },
  };
  const rowNotes = { maria: 'Sin disponibilidad compartida' };
  const cellOf = (row: HTMLElement, date: string) => row.querySelector<HTMLElement>(`td[data-date="${date}"]`)!;

  it('shades available cells and gives every cue a text: in the add button name, its tooltip and the cell', () => {
    setup({ cellNotes, rowNotes });
    const ana = rowOf(/Ana Rivera/);
    const mon = cellOf(ana, '2026-12-07');
    expect(mon).toHaveClass('msu-week-avail');
    expect(mon).toHaveAttribute('data-available', 'true');
    const add = within(mon).getByRole('button', { name: 'Nuevo turno: Ana Rivera, lun 7, Disponible 4:00–12:00 a. m.' });
    expect(add).toHaveAttribute('title', 'Disponible 4:00–12:00 a. m.');
    expect(within(mon).getByText('Disponible 4:00–12:00 a. m.')).toHaveClass('msu-week-note');

    const tue = cellOf(ana, '2026-12-08');
    expect(tue).not.toHaveClass('msu-week-avail');
    expect(within(tue).getByRole('button', { name: 'Nuevo turno: Ana Rivera, mar 8, No disponible' })).toBeInTheDocument();
    // A day without a note: no shading, no extra text.
    expect(cellOf(ana, '2026-12-09')).not.toHaveAttribute('data-available');
    expect(within(cellOf(ana, '2026-12-09')).getByRole('button', { name: 'Nuevo turno: Ana Rivera, mié 9' })).toBeInTheDocument();
  });

  it('shows the row note under the name, read with the row header', () => {
    setup({ cellNotes, rowNotes });
    expect(screen.getByRole('rowheader', { name: /María Soto.*Sin disponibilidad compartida/ })).toBeInTheDocument();
    expect(cellOf(rowOf(/María Soto/), '2026-12-07')).not.toHaveClass('msu-week-avail');
  });

  it('a conflict card shows its reason as text and in its name', () => {
    setup();
    const card = within(rowOf(/Luis Cruz/)).getByRole('button', { name: /Conflicto/ });
    expect(within(card).getByText('Tiene otro turno')).toHaveClass('msu-wcard-reason');
    expect(card).toHaveAccessibleName(/motivo: Tiene otro turno/);
  });

  it('has no axe violations with availability cues', async () => {
    const { container } = setup({ cellNotes, rowNotes });
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});

describe('WeekGrid motion (T1813)', () => {
  // A card's offset comes from its shift id in `offsets`, so a test can move one and re-render.
  let offsets: Record<string, number>;
  let animate: ReturnType<typeof vi.fn>;

  function stubMatchMedia(reduce: boolean) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: reduce && query.includes('prefers-reduced-motion: reduce'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        onchange: null,
        dispatchEvent: () => false,
      }),
    });
  }

  beforeEach(() => {
    stubMatchMedia(false);
    offsets = { 'ana-mon': 100 };
    animate = vi.fn(() => ({ cancel: vi.fn() }));
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, writable: true, value: animate });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const id = (this as HTMLElement).dataset?.shift;
      const x = id ? (offsets[id] ?? 0) : 0;
      const rect = { x, y: 0, left: x, top: 0, width: 10, height: 10, right: x + 10, bottom: 10 };
      return { ...rect, toJSON: () => rect } as DOMRect;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  const motionProps = (over: Partial<WeekGridProps> = {}): WeekGridProps => ({
    timezone: 'America/Puerto_Rico',
    date: '2026-12-09',
    today: '2026-12-11',
    resources,
    shifts,
    statusOf,
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    ...over,
  });

  const track = (container: HTMLElement) => container.querySelector<HTMLElement>('.msu-week-grid')!;

  it('does not slide the week on the first render', () => {
    const { container } = render(<WeekGrid {...motionProps()} />);
    expect(track(container)).not.toHaveClass('msu-week-enter-next');
    expect(track(container)).not.toHaveClass('msu-week-enter-prev');
    expect(track(container)).not.toHaveAttribute('data-week-dir');
  });

  it('slides the week in from the right when moving to the next week', () => {
    const { container, rerender } = render(<WeekGrid {...motionProps()} />);
    rerender(<WeekGrid {...motionProps({ date: '2026-12-16' })} />);
    expect(track(container)).toHaveAttribute('data-week-dir', 'next');
    expect(track(container)).toHaveClass('msu-week-enter-next');
    expect(track(container)).not.toHaveClass('msu-week-enter-prev');
  });

  it('slides the week in from the left when moving to the previous week', () => {
    const { container, rerender } = render(<WeekGrid {...motionProps({ date: '2026-12-16' })} />);
    rerender(<WeekGrid {...motionProps({ date: '2026-12-09' })} />);
    expect(track(container)).toHaveAttribute('data-week-dir', 'prev');
    expect(track(container)).toHaveClass('msu-week-enter-prev');
    expect(track(container)).not.toHaveClass('msu-week-enter-next');
  });

  it('does not slide when the date changes within the same week', () => {
    const { container, rerender } = render(<WeekGrid {...motionProps()} />);
    rerender(<WeekGrid {...motionProps({ date: '2026-12-11' })} />);
    expect(track(container)).not.toHaveClass('msu-week-enter-next');
    expect(track(container)).not.toHaveAttribute('data-week-dir');
  });

  it('under reduced motion the direction is recorded but no slide class is applied', () => {
    stubMatchMedia(true);
    const { container, rerender } = render(<WeekGrid {...motionProps()} />);
    rerender(<WeekGrid {...motionProps({ date: '2026-12-16' })} />);
    expect(track(container)).toHaveAttribute('data-week-dir', 'next');
    expect(track(container)).not.toHaveClass('msu-week-enter-next');
  });

  it('glides a card that moves to another cell from its old spot (FLIP)', () => {
    const { rerender } = render(<WeekGrid {...motionProps()} />);
    offsets['ana-mon'] = 300;
    rerender(<WeekGrid {...motionProps({ shifts: shifts.map((sh) => ({ ...sh })) })} />);
    expect(animate).toHaveBeenCalledTimes(1);
    const [frames] = animate.mock.calls[0] as [Keyframe[]];
    expect(frames[0]).toEqual({ transform: 'translate(-200px, 0px)' });
  });

  it('does not glide cards under reduced motion', () => {
    stubMatchMedia(true);
    const { rerender } = render(<WeekGrid {...motionProps()} />);
    offsets['ana-mon'] = 300;
    rerender(<WeekGrid {...motionProps({ shifts: shifts.map((sh) => ({ ...sh })) })} />);
    expect(animate).not.toHaveBeenCalled();
  });
});
