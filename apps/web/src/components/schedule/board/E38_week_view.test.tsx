// @vitest-environment jsdom
// T1203: the owner board with the real scheduler-ui week grid (team-by-day), the toolbar and the shift editor.
// Server Actions are mocked; everything else is real.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as actions from './actions';
import { ScheduleBoard, VIEW_STORAGE_KEY } from './ScheduleBoard';

vi.mock('./actions', () => ({
  moveShift: vi.fn(),
  resizeShift: vi.fn(),
  cancelShift: vi.fn(),
  createShift: vi.fn(),
  publishWeek: vi.fn(),
  copyPreviousWeek: vi.fn(),
}));

const copy = esPR.owner.schedule;
const R = 'r1';

// Week of Mon 2026-12-07; "today" is Wed 9. Puerto Rico is UTC-4.
const dto = (over: Partial<ShiftDto>): ShiftDto => ({
  id: 's1',
  restaurantId: R,
  staffId: 'p1',
  userId: null,
  staffName: 'Ana Rivera',
  positionId: 'pos-server',
  positionCode: 'SERVER',
  startAt: '2026-12-07T20:00:00.000Z', // Mon 4 p.m.
  endAt: '2026-12-08T01:00:00.000Z', // 9 p.m.
  status: 'ASSIGNED',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 2,
  ...over,
});

const shifts: ShiftDto[] = [
  dto({}),
  dto({ id: 's2', staffId: 'p2', staffName: 'Luis Cruz', positionId: 'pos-cook', positionCode: 'COOK', startAt: '2026-12-08T19:00:00.000Z', endAt: '2026-12-09T00:00:00.000Z', status: 'DRAFT' }),
  dto({ id: 's3', staffId: null, staffName: null, startAt: '2026-12-10T20:00:00.000Z', endAt: '2026-12-11T01:00:00.000Z', status: 'PUBLISHED' }),
  dto({ id: 's4', staffId: 'p2', staffName: 'Luis Cruz', positionId: 'pos-cook', positionCode: 'COOK', startAt: '2026-12-11T19:00:00.000Z', endAt: '2026-12-12T00:00:00.000Z', status: 'CANCELLED' }),
];

const staff: StaffDto[] = [
  { staffId: 'p1', userId: 'u1', displayName: 'Ana Rivera', engagement: 'PERMANENT', status: 'ACTIVE' },
  { staffId: 'p2', userId: 'u2', displayName: 'Luis Cruz', engagement: 'PERMANENT', status: 'ACTIVE' },
];
const positions: PositionDto[] = [
  { id: 'pos-server', restaurantId: R, code: 'SERVER', name: 'Mesero de salón', archived: false },
  { id: 'pos-cook', restaurantId: R, code: 'COOK', name: 'Cocina', archived: false },
];

function renderBoard(initialShifts = shifts) {
  return render(
    <ScheduleBoard
      restaurantId={R}
      weekStart="2026-12-07"
      today="2026-12-09"
      initialShifts={initialShifts}
      staff={staff}
      positions={positions}
      basePath="/schedule/r1"
    />,
  );
}

const weekGrid = () => screen.getByRole('grid', { name: 'Horario semanal por empleado' });
const rowOf = (name: RegExp) => within(weekGrid()).getAllByRole('row').find((r) => within(r).queryByRole('rowheader', { name }))!;

describe('Owner schedule board: week view (T1203)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });
  afterEach(() => cleanup());

  it('E38 owner plans the week in the team-by-day view: creates and edits a shift with the keyboard; status is readable without color', async () => {
    const user = userEvent.setup();
    const created = dto({ id: 'new', startAt: '2026-12-09T20:00:00.000Z', endAt: '2026-12-10T02:00:00.000Z', status: 'DRAFT', version: 1 });
    const edited = { ...created, startAt: '2026-12-09T19:00:00.000Z', version: 2 };
    vi.mocked(actions.createShift).mockResolvedValue({ ok: true, data: created });
    vi.mocked(actions.moveShift).mockResolvedValue({ ok: true, data: edited });
    renderBoard();

    // Status is text on every card: Confirmado / Pendiente / Abierto / Cancelado (colour is only supplementary).
    const pills = [...weekGrid().querySelectorAll('[data-shift] .msu-pill')].map((p) => p.textContent);
    expect(pills.sort()).toEqual(['Abierto', 'Cancelado', 'Confirmado', 'Pendiente']);

    // One tab stop in the grid; it starts on "Sin asignar", today's column.
    const stops = weekGrid().querySelectorAll<HTMLElement>('[tabindex="0"]');
    expect(stops).toHaveLength(1);
    stops[0]!.focus();
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Sin asignar, mié 9');

    // Create: down past Luis to Ana's empty Wednesday, Enter opens the editor prefilled for her and that day.
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Luis Cruz, mié 9');
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveAccessibleName('Nuevo turno: Ana Rivera, mié 9');
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: copy.newShiftTitle });
    expect(within(dialog).getByLabelText(copy.dateLabel)).toHaveValue('2026-12-09');
    expect(within(dialog).getByLabelText(copy.startLabel)).toHaveValue('16:00'); // her usual shift
    expect(within(dialog).getByLabelText(copy.endLabel)).toHaveValue('21:00');
    expect(within(dialog).getByLabelText(copy.assigneeLabel)).toHaveValue('p1');
    expect(within(dialog).getByLabelText(copy.positionLabel)).toHaveValue('pos-server');
    const end = within(dialog).getByLabelText(copy.endLabel);
    await user.clear(end);
    await user.type(end, '22:00{Enter}');
    expect(actions.createShift).toHaveBeenCalledWith({
      restaurantId: R,
      resourceId: 'p1',
      positionId: 'pos-server',
      start: '2026-12-09T20:00:00.000Z',
      end: '2026-12-10T02:00:00.000Z',
    });
    expect(await screen.findByText(copy.created)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    const card = within(rowOf(/Ana Rivera/)).getByRole('button', { name: /mié 9, Pendiente/ });
    expect(card).toHaveAttribute('aria-current', 'true'); // the new shift is the selected one

    // Edit: focus the card, Enter opens the editor; change the start and save with Enter.
    card.focus();
    await user.keyboard('{Enter}');
    const editDialog = await screen.findByRole('dialog', { name: copy.editShiftTitle });
    expect(within(editDialog).getByText('Pendiente')).toBeInTheDocument();
    const start = within(editDialog).getByLabelText(copy.startLabel);
    await user.clear(start);
    await user.type(start, '15:00{Enter}');
    expect(actions.moveShift).toHaveBeenCalledWith({
      restaurantId: R,
      id: 'new',
      version: 1,
      resourceId: 'p1',
      positionId: 'pos-server',
      start: '2026-12-09T19:00:00.000Z',
      end: '2026-12-10T02:00:00.000Z',
    });
    expect(await screen.findByText(copy.saved)).toBeInTheDocument();
    expect(within(rowOf(/Ana Rivera/)).getByRole('button', { name: /^3–10\sp\.\sm\., Mesero\/a, Ana Rivera, mié 9, Pendiente$/ })).toBeInTheDocument();
  });

  it('shows rows as "name · position" after "Sin asignar", with today highlighted', () => {
    renderBoard();
    const headers = within(weekGrid()).getAllByRole('rowheader').map((h) => h.getAttribute('title') ?? h.textContent);
    expect(headers).toEqual(['Sin asignar', 'Luis Cruz', 'Ana Rivera']); // sorted by position, then name
    expect(within(weekGrid()).getByRole('rowheader', { name: /Ana Rivera\s*·\s*Mesero\/a/ })).toBeInTheDocument();
    expect(within(weekGrid()).getByRole('columnheader', { current: 'date' })).toHaveTextContent('Mié 9');
  });

  it('filters by role from the toolbar ("Todos los roles" shows everyone)', async () => {
    const user = userEvent.setup();
    renderBoard();
    const filter = screen.getByRole('combobox', { name: copy.roleFilterLabel });
    expect(filter).toHaveDisplayValue(copy.allRoles);
    await user.selectOptions(filter, 'Cocinero/a');
    const names = within(weekGrid()).getAllByRole('rowheader').map((h) => h.getAttribute('title') ?? h.textContent);
    expect(names).toEqual(['Sin asignar', 'Luis Cruz']);
    expect(weekGrid().querySelectorAll('[data-shift]')).toHaveLength(2);
    await user.selectOptions(filter, copy.allRoles);
    expect(weekGrid().querySelectorAll('[data-shift]')).toHaveLength(4);
  });

  it('switches to "Vista por horas" (the drag timeline) and remembers the choice', async () => {
    const user = userEvent.setup();
    const { unmount } = renderBoard();
    const views = screen.getByRole('group', { name: copy.viewLabel });
    expect(within(views).getByRole('button', { name: copy.viewWeek })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(views).getByRole('button', { name: copy.viewHours }));
    expect(screen.getByRole('grid', { name: 'Horario de turnos' })).toBeInTheDocument();
    expect(screen.queryByRole('grid', { name: 'Horario semanal por empleado' })).toBeNull();
    expect(window.localStorage.getItem(VIEW_STORAGE_KEY)).toBe('hours');
    unmount();
    renderBoard();
    expect(await screen.findByRole('grid', { name: 'Horario de turnos' })).toBeInTheDocument();
  });

  it('keeps week navigation, "Hoy", publish and copy in the toolbar', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.publishWeek).mockResolvedValue({ ok: true, data: { published: [], count: 0 } as never });
    renderBoard();
    expect(screen.getByRole('link', { name: copy.prevWeek })).toHaveAttribute('href', '/schedule/r1?week=2026-11-30');
    expect(screen.getByRole('link', { name: copy.nextWeek })).toHaveAttribute('href', '/schedule/r1?week=2026-12-14');
    expect(screen.getByRole('link', { name: copy.today })).toHaveAttribute('href', '/schedule/r1');
    expect(screen.getByRole('link', { name: copy.today })).toHaveAttribute('aria-current', 'date');
    expect(screen.getByText('7–13 dic 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: copy.publishWeek }));
    expect(actions.publishWeek).toHaveBeenCalledWith(R, '2026-12-07');
    expect(screen.getByRole('button', { name: copy.copyPreviousWeek })).toBeEnabled();
  });

  it('"Nuevo turno" opens the editor for an open shift today; a refused create keeps the editor open with the message', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.createShift).mockResolvedValue({ ok: false, code: 'SHIFT_OVERLAP', message: copy.actionErrors.overlap });
    renderBoard();
    await user.click(screen.getByRole('button', { name: copy.newShift }));
    const dialog = await screen.findByRole('dialog', { name: copy.newShiftTitle });
    expect(within(dialog).getByLabelText(copy.assigneeLabel)).toHaveValue('');
    expect(within(dialog).getByLabelText(copy.dateLabel)).toHaveValue('2026-12-09');
    await user.click(within(dialog).getByRole('button', { name: copy.createShift }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(copy.actionErrors.overlap);
    expect(actions.createShift).toHaveBeenCalledWith(expect.objectContaining({ resourceId: null }));
  });

  it('cancels a shift from the editor', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.cancelShift).mockResolvedValue({ ok: true, data: { ...shifts[0]!, status: 'CANCELLED', version: 3 } });
    renderBoard();
    await user.click(within(rowOf(/Ana Rivera/)).getByRole('button', { name: /Confirmado/ }));
    const dialog = await screen.findByRole('dialog', { name: copy.editShiftTitle });
    await user.click(within(dialog).getByRole('button', { name: copy.cancelShift }));
    expect(actions.cancelShift).toHaveBeenCalledWith({ restaurantId: R, id: 's1' });
    expect(await screen.findByText(copy.cancelled)).toBeInTheDocument();
    expect(within(rowOf(/Ana Rivera/)).getByRole('button', { name: /lun 7, Cancelado/ })).toBeInTheDocument();
  });

  it('an end before the start means the next day (overnight); the position follows the person', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.createShift).mockResolvedValue({ ok: true, data: dto({ id: 'n2' }) });
    renderBoard();
    await user.click(within(rowOf(/Luis Cruz/)).getByRole('button', { name: 'Nuevo turno: Luis Cruz, vie 11' }));
    const dialog = await screen.findByRole('dialog', { name: copy.newShiftTitle });
    expect(within(dialog).getByLabelText(copy.positionLabel)).toHaveValue('pos-cook');
    await user.clear(within(dialog).getByLabelText(copy.startLabel));
    await user.type(within(dialog).getByLabelText(copy.startLabel), '22:00');
    await user.clear(within(dialog).getByLabelText(copy.endLabel));
    await user.type(within(dialog).getByLabelText(copy.endLabel), '02:00');
    await user.click(within(dialog).getByRole('button', { name: copy.createShift }));
    expect(actions.createShift).toHaveBeenCalledWith(
      expect.objectContaining({ resourceId: 'p2', start: '2026-12-12T02:00:00.000Z', end: '2026-12-12T06:00:00.000Z' }),
    );
  });
});
