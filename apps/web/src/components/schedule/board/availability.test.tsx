// @vitest-environment jsdom
// T1600: the owner board with the real week grid, showing shared availability, days off and conflicts.
// Server Actions are mocked; everything else is real.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardAvailability } from 'components/schedule/adapter';
import * as actions from './actions';
import { ScheduleBoard } from './ScheduleBoard';

vi.mock('./actions', () => ({
  moveShift: vi.fn(),
  resizeShift: vi.fn(),
  cancelShift: vi.fn(),
  createShift: vi.fn(),
  publishWeek: vi.fn(),
  copyPreviousWeek: vi.fn(),
}));

const copy = esPR.owner.schedule;
const a = copy.availability;
const R = 'r1';

// Week of Mon 2027-03-01, Puerto Rico (UTC-4). Valeria shares Wed-Sun 10:00-24:00; Ana never shared;
// Héctor shares Tue-Sun 16:00-24:00 and is busy elsewhere on Saturday 17:00-23:00.
const dto = (over: Partial<ShiftDto>): ShiftDto => ({
  id: 'val-tue',
  restaurantId: R,
  staffId: 'stf-val',
  userId: null,
  staffName: 'Valeria Ortiz',
  positionId: 'pos-server',
  positionCode: 'SERVER',
  startAt: '2027-03-02T21:00:00.000Z', // Tue 5 p.m.
  endAt: '2027-03-03T03:00:00.000Z', // 11 p.m.
  status: 'DRAFT',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
  ...over,
});

const shifts: ShiftDto[] = [
  dto({}),
  dto({ id: 'val-wed', startAt: '2027-03-03T21:00:00.000Z', endAt: '2027-03-04T03:00:00.000Z' }),
  dto({ id: 'ana-thu', staffId: 'stf-ana', staffName: 'Ana Rivera', startAt: '2027-03-04T21:00:00.000Z', endAt: '2027-03-05T03:00:00.000Z' }),
  dto({ id: 'hec-sat', staffId: 'stf-hec', staffName: 'Héctor Rosado', startAt: '2027-03-06T21:00:00.000Z', endAt: '2027-03-07T03:00:00.000Z' }),
  dto({ id: 'ana-fri', staffId: 'stf-ana', staffName: 'Ana Rivera', startAt: '2027-03-05T21:00:00.000Z', endAt: '2027-03-06T03:00:00.000Z', status: 'PUBLISHED' }),
];

const staff: StaffDto[] = [
  { staffId: 'stf-ana', userId: 'u-ana', displayName: 'Ana Rivera', engagement: 'PERMANENT', status: 'ACTIVE' },
  { staffId: 'stf-hec', userId: 'u-hec', displayName: 'Héctor Rosado', engagement: 'PERMANENT', status: 'ACTIVE' },
  { staffId: 'stf-val', userId: 'u-val', displayName: 'Valeria Ortiz', engagement: 'PERMANENT', status: 'ACTIVE' },
];
const positions: PositionDto[] = [{ id: 'pos-server', restaurantId: R, code: 'SERVER', name: 'Mesero de salón', archived: false }];

const nights = (days: string[], from: number) =>
  days.map((d) => ({
    startAt: `2027-03-${d}T${String(from + 4).padStart(2, '0')}:00:00.000Z`,
    endAt: `2027-03-${String(Number(d) + 1).padStart(2, '0')}T04:00:00.000Z`,
  }));

const availability: BoardAvailability = {
  people: {
    'stf-val': { shared: true, windows: nights(['03', '04', '05', '06', '07'], 10), busy: [] },
    'stf-ana': { shared: false, windows: [], busy: [] },
    'stf-hec': {
      shared: true,
      windows: nights(['02', '03', '04', '05', '06', '07'], 16),
      busy: [{ startAt: '2027-03-06T21:00:00.000Z', endAt: '2027-03-07T03:00:00.000Z' }],
    },
  },
  timeOff: [{ staffId: 'stf-ana', startAt: '2027-03-04T04:00:00.000Z', endAt: '2027-03-05T04:00:00.000Z' }],
};

function renderBoard(props: { availability?: BoardAvailability & { incomplete?: boolean }; initialShifts?: ShiftDto[] } = {}) {
  return render(
    <ScheduleBoard
      restaurantId={R}
      weekStart="2027-03-01"
      today="2027-03-01"
      initialShifts={props.initialShifts ?? shifts}
      staff={staff}
      availability={'availability' in props ? props.availability : availability}
      positions={positions}
      basePath="/schedule/r1"
    />,
  );
}

const weekGrid = () => screen.getByRole('grid', { name: 'Horario semanal por empleado' });
const rowOf = (name: RegExp) => within(weekGrid()).getAllByRole('row').find((r) => within(r).queryByRole('rowheader', { name }))!;
const cellOf = (row: HTMLElement, date: string) => row.querySelector<HTMLElement>(`td[data-date="${date}"]`)!;
const cardOf = (id: string) => weekGrid().querySelector<HTMLElement>(`[data-shift="${id}"]`)!;

describe('Owner board: availability, days off and conflicts (T1600)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });
  afterEach(() => cleanup());

  it('shades the days a person shared, with the hours as text; no shading for days without availability', () => {
    renderBoard();
    const valeria = rowOf(/Valeria Ortiz/);
    const wed = cellOf(valeria, '2027-03-03');
    expect(wed).toHaveClass('msu-week-avail');
    const add = within(wed).getByRole('button', { name: /^Nuevo turno: Valeria Ortiz, mié 3, Disponible / });
    expect(add.getAttribute('title')).toBe('Disponible 10:00 a. m.–12:00 a. m.');
    const tue = cellOf(valeria, '2027-03-02');
    expect(tue).not.toHaveClass('msu-week-avail');
    expect(within(tue).getByRole('button', { name: `Nuevo turno: Valeria Ortiz, mar 2, ${a.notAvailable}` })).toBeInTheDocument();
  });

  it('people who never shared say "Sin disponibilidad compartida" and get no shading', () => {
    renderBoard();
    expect(within(weekGrid()).getByRole('rowheader', { name: new RegExp(`Ana Rivera.*${a.notShared}`) })).toBeInTheDocument();
    expect(rowOf(/Ana Rivera/).querySelectorAll('.msu-week-avail')).toHaveLength(0);
    expect(within(weekGrid()).queryByRole('rowheader', { name: new RegExp(`Valeria Ortiz.*${a.notShared}`) })).toBeNull();
  });

  it('marks each conflict with its reason as text and in the card name; other shifts stay plain', () => {
    renderBoard();
    expect(cardOf('val-tue')).toHaveClass('msu-wcard-conflict');
    expect(cardOf('val-tue')).toHaveAccessibleName(new RegExp(`Conflicto, motivo: ${a.outside}`));
    expect(within(cardOf('val-tue')).getByText(a.outside)).toBeInTheDocument();
    expect(cardOf('ana-thu')).toHaveAccessibleName(new RegExp(`motivo: ${a.timeOff}`));
    // Busy elsewhere: only the reason, never the other place or its hours.
    expect(cardOf('hec-sat')).toHaveAccessibleName(new RegExp(`motivo: ${a.overlap}`));
    expect(cardOf('val-wed')).not.toHaveClass('msu-wcard-conflict');
    expect(cardOf('ana-fri')).not.toHaveClass('msu-wcard-conflict'); // never shared: no availability conflict
    // Héctor's Saturday cell says "ocupado", without hours.
    const sat = within(cellOf(rowOf(/Héctor Rosado/), '2027-03-06')).getByRole('button', { name: /^Nuevo turno: Héctor Rosado, sáb 6/ });
    expect(sat.getAttribute('title')).toMatch(/· ocupado$/);
  });

  it('"Publicar semana" lists the draft conflicts first; publishing anyway still publishes (warn, never block)', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.publishWeek).mockResolvedValue({ ok: true, data: { published: [], count: 0 } as never });
    renderBoard();

    await user.click(screen.getByRole('button', { name: copy.publishWeek }));
    expect(actions.publishWeek).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: a.publishTitle });
    expect(dialog).toHaveAccessibleDescription(a.publishIntro(3));
    const items = within(dialog).getAllByRole('listitem');
    expect(items.map((li) => li.getAttribute('data-conflict'))).toEqual(['val-tue', 'ana-thu', 'hec-sat']);
    expect(items[0]).toHaveTextContent(/Valeria Ortiz · martes, 2 de marzo · .*Fuera de su disponibilidad/);

    await user.click(within(dialog).getByRole('button', { name: a.publishBack }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.publishWeek).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: copy.publishWeek }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: a.publishAnyway }));
    expect(actions.publishWeek).toHaveBeenCalledWith(R, '2027-03-01');
    expect(await screen.findByText(copy.published)).toBeInTheDocument();
  });

  it('without draft conflicts "Publicar semana" publishes right away', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.publishWeek).mockResolvedValue({ ok: true, data: { published: [], count: 0 } as never });
    renderBoard({ initialShifts: [shifts[1]!] });
    await user.click(screen.getByRole('button', { name: copy.publishWeek }));
    expect(actions.publishWeek).toHaveBeenCalledWith(R, '2027-03-01');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('when availability could not be loaded the board says so and still marks overlaps on the board', () => {
    const overlap = dto({ id: 'val-tue-2', startAt: '2027-03-02T22:00:00.000Z', endAt: '2027-03-03T01:00:00.000Z' });
    renderBoard({ availability: { people: null, timeOff: [], incomplete: true }, initialShifts: [shifts[0]!, overlap] });
    expect(screen.getByText(a.loadFailed)).toBeInTheDocument();
    expect(weekGrid().querySelectorAll('.msu-week-avail')).toHaveLength(0);
    expect(cardOf('val-tue')).toHaveAccessibleName(new RegExp(`motivo: ${a.overlap}`));
    expect(within(weekGrid()).queryByRole('rowheader', { name: new RegExp(a.notShared) })).toBeNull();
  });

  it('keyboard: arrows reach a conflict card and an availability cue, each with its text in the focused name', async () => {
    const user = userEvent.setup();
    renderBoard();
    // From Valeria's Tuesday conflict card, the next stop down is the add button of that cell ("No disponible").
    within(rowOf(/Valeria Ortiz/)).getByRole('button', { name: /Conflicto, motivo: Fuera de su disponibilidad/ }).focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveAccessibleName(`Nuevo turno: Valeria Ortiz, mar 2, ${a.notAvailable}`);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toHaveAccessibleName(/Valeria Ortiz, mié 3/);
  });
});
