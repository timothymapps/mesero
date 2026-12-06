// @vitest-environment jsdom
// T1602: "Sugerir semana" on the board. The button is disabled with no open shift; the preview comes from the board's
// data; "Aplicar" saves only the ticked rows through moveShift (the editor's save path) and never publishes.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as actions from './actions';
import { ScheduleBoard } from './ScheduleBoard';

// The timeline is the view these tests use (remembered in localStorage); the widget itself is not under test.
vi.mock('@mesero/scheduler-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mesero/scheduler-ui')>()),
  Scheduler: () => null,
}));

vi.mock('./actions', () => ({
  moveShift: vi.fn(),
  resizeShift: vi.fn(),
  cancelShift: vi.fn(),
  createShift: vi.fn(),
  publishWeek: vi.fn(),
  copyPreviousWeek: vi.fn(),
}));

const copy = esPR.owner.schedule.suggestWeek;

/** Puerto Rico wall clock on the week of Monday 2026-12-07 (day 0 = Monday). */
const pr = (day: number, hour: number) => new Date(Date.UTC(2026, 11, 7 + day, 4 + hour)).toISOString();

function shift(over: Partial<ShiftDto> & Pick<ShiftDto, 'id' | 'positionId' | 'positionCode'>): ShiftDto {
  return {
    restaurantId: 'r1',
    staffId: null,
    userId: null,
    staffName: null,
    startAt: pr(0, 10),
    endAt: pr(0, 18),
    status: 'DRAFT',
    source: 'SCHEDULE',
    hourlyRateCents: null,
    note: null,
    version: 1,
    ...over,
  };
}

const staff: StaffDto[] = [
  { staffId: 'p1', userId: 'u-ana', displayName: 'Ana Rodríguez', engagement: 'PERMANENT', status: 'ACTIVE' },
  { staffId: 'p2', userId: 'u-bruno', displayName: 'Bruno Vélez', engagement: 'PERMANENT', status: 'ACTIVE' },
];
const positions: PositionDto[] = [
  { id: 'pos-server', restaurantId: 'r1', code: 'SERVER', name: 'Mesero/a', archived: false },
  { id: 'pos-cook', restaurantId: 'r1', code: 'COOK', name: 'Cocinero/a', archived: false },
];

// Ana works Monday 10–6 (8 h). Bruno works Sunday 10–6 as a server, so neither can cook.
const assigned = [
  shift({ id: 'mon', staffId: 'p1', staffName: 'Ana Rodríguez', positionId: 'pos-server', positionCode: 'SERVER', status: 'PUBLISHED', startAt: pr(0, 10), endAt: pr(0, 18) }),
  shift({ id: 'sun', staffId: 'p2', staffName: 'Bruno Vélez', positionId: 'pos-server', positionCode: 'SERVER', status: 'PUBLISHED', startAt: pr(6, 10), endAt: pr(6, 18) }),
];
// Open: Tuesday and Thursday servers, and a Wednesday cook nobody has.
const open = [
  shift({ id: 'tue', positionId: 'pos-server', positionCode: 'SERVER', startAt: pr(1, 10), endAt: pr(1, 18), version: 2 }),
  shift({ id: 'thu', positionId: 'pos-server', positionCode: 'SERVER', startAt: pr(3, 10), endAt: pr(3, 18) }),
  shift({ id: 'wed-cook', positionId: 'pos-cook', positionCode: 'COOK', startAt: pr(2, 10), endAt: pr(2, 18) }),
];

function renderBoard(initialShifts: ShiftDto[]) {
  return render(
    <ScheduleBoard
      restaurantId="r1"
      weekStart="2026-12-07"
      today="2026-12-07"
      initialShifts={initialShifts}
      staff={staff}
      positions={positions}
    />,
  );
}

describe('ScheduleBoard "Sugerir semana" (T1602)', () => {
  beforeEach(() => {
    // Pin "now" before the fixture week (Mon 2026-12-07): the open shifts stay in the future, so they are postable.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T12:00:00.000Z'));
    window.localStorage.setItem('mesero.schedule.view', 'hours');
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('is disabled when the week has no unassigned shift', () => {
    renderBoard(assigned);
    expect(screen.getByRole('button', { name: copy.button })).toBeDisabled();
  });

  it('is enabled with an open shift, and opens a preview of the suggested people and the unfilled shifts', async () => {
    const user = userEvent.setup();
    renderBoard([...assigned, ...open]);
    const button = screen.getByRole('button', { name: copy.button });
    expect(button).toBeEnabled();
    await user.click(button);

    const dialog = screen.getByRole('dialog', { name: copy.title });
    // Tuesday goes to Ana (the first person by hours tie), Thursday to Bruno: fair spread across the week.
    expect(within(dialog).getByRole('checkbox', { name: /Ana Rodríguez/ })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: /Bruno Vélez/ })).toBeChecked();
    expect(within(dialog).getByText(copy.unfilledTitle)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: copy.postGig })).toHaveAttribute('href', '/offers/r1?shift=wed-cook');
    expect(actions.moveShift).not.toHaveBeenCalled();
  });

  it('applies only the ticked rows through the save path, and they stay drafts (nothing is published)', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.moveShift).mockImplementation(async (input) => {
      const base = open.find((s) => s.id === input.id)!;
      return {
        ok: true,
        data: { ...base, staffId: input.resourceId, staffName: input.resourceId === 'p1' ? 'Ana Rodríguez' : 'Bruno Vélez', version: base.version + 1 },
      };
    });
    renderBoard([...assigned, ...open]);
    await user.click(screen.getByRole('button', { name: copy.button }));
    const dialog = screen.getByRole('dialog', { name: copy.title });

    // Untick Ana's Tuesday: only Bruno's Thursday is applied.
    await user.click(within(dialog).getByRole('checkbox', { name: /Ana Rodríguez/ }));
    await user.click(within(dialog).getByRole('button', { name: copy.apply(1) }));

    expect(actions.moveShift).toHaveBeenCalledTimes(1);
    expect(actions.moveShift).toHaveBeenCalledWith({
      restaurantId: 'r1',
      id: 'thu',
      version: 1,
      resourceId: 'p2',
      start: pr(3, 10),
      end: pr(3, 18),
    });
    expect(actions.publishWeek).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: copy.title })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(copy.applied(1));
  });

  it('with every row ticked, saves each proposal once with its version from the preview', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.moveShift).mockImplementation(async (input) => {
      const base = open.find((s) => s.id === input.id)!;
      return { ok: true, data: { ...base, staffId: input.resourceId, version: base.version + 1 } };
    });
    renderBoard([...assigned, ...open]);
    await user.click(screen.getByRole('button', { name: copy.button }));
    const dialog = screen.getByRole('dialog', { name: copy.title });
    await user.click(within(dialog).getByRole('button', { name: copy.apply(2) }));

    expect(actions.moveShift).toHaveBeenCalledTimes(2);
    expect(vi.mocked(actions.moveShift).mock.calls.map(([input]) => [input.id, input.resourceId, input.version])).toEqual([
      ['tue', 'p1', 2],
      ['thu', 'p2', 1],
    ]);
    expect(actions.publishWeek).not.toHaveBeenCalled();
  });

  it('a failed save is shown as an alert and the other rows still apply', async () => {
    const user = userEvent.setup();
    vi.mocked(actions.moveShift)
      .mockResolvedValueOnce({ ok: false, code: 'CONFLICT', message: 'Cambió mientras lo mirabas.' })
      .mockResolvedValueOnce({ ok: true, data: { ...open[1]!, staffId: 'p2', version: 2 } });
    renderBoard([...assigned, ...open]);
    await user.click(screen.getByRole('button', { name: copy.button }));
    await user.click(within(screen.getByRole('dialog', { name: copy.title })).getByRole('button', { name: copy.apply(2) }));
    expect(actions.moveShift).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('alert')).toHaveTextContent(copy.failed(1));
    expect(screen.getByRole('status')).toHaveTextContent(copy.applied(1));
  });
});
