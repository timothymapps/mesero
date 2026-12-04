// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as actions from './actions';
import { ScheduleBoard } from './ScheduleBoard';
import { actionMessage } from './result';

// The widget is replaced by a stub that records the props, so the handlers can be called directly.
const captured = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
// The timeline ("Vista por horas", remembered in localStorage) is the view these tests drive.
vi.mock('@mesero/scheduler-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mesero/scheduler-ui')>()),
  Scheduler: (props: Record<string, unknown>) => {
    captured.props = props;
    return null;
  },
}));

vi.mock('./actions', () => ({
  moveShift: vi.fn(),
  resizeShift: vi.fn(),
  cancelShift: vi.fn(),
  createShift: vi.fn(),
  publishWeek: vi.fn(),
  copyPreviousWeek: vi.fn(),
}));

const copy = esPR.owner.schedule;

const shift: ShiftDto = {
  id: 's1',
  restaurantId: 'r1',
  staffId: 'p1',
  userId: null,
  staffName: 'Ana',
  positionId: 'pos-server',
  positionCode: 'SERVER',
  startAt: '2026-12-07T14:00:00.000Z',
  endAt: '2026-12-07T22:00:00.000Z',
  status: 'PUBLISHED',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
};

const staff: StaffDto[] = [{ staffId: 'p1', userId: 'u-ana', displayName: 'Ana', engagement: 'PERMANENT', status: 'ACTIVE' }];
const positions: PositionDto[] = [
  { id: 'pos-server', restaurantId: 'r1', code: 'SERVER', name: 'Mesero de salón', archived: false },
  { id: 'pos-cook', restaurantId: 'r1', code: 'COOK', name: 'Cocina', archived: false },
];

function renderBoard() {
  return render(
    <ScheduleBoard restaurantId="r1" weekStart="2026-12-07" initialShifts={[shift]} staff={staff} positions={positions} />,
  );
}

function handler(name: string): (...args: unknown[]) => Promise<unknown> {
  const fn = captured.props?.[name] as ((...args: unknown[]) => Promise<unknown>) | undefined;
  if (!fn) throw new Error(`handler ${name} not rendered`);
  return fn;
}

describe('ScheduleBoard', () => {
  beforeEach(() => {
    window.localStorage.setItem('mesero.schedule.view', 'hours');
    vi.clearAllMocks();
    captured.props = null;
  });
  afterEach(() => cleanup());

  it('shows the Spanish message in an alert and rejects the move so the widget rolls back', async () => {
    const message = actionMessage('CONFLICT');
    vi.mocked(actions.moveShift).mockResolvedValue({ ok: false, code: 'CONFLICT', message });
    renderBoard();

    await act(async () => {
      await expect(
        handler('onMove')({
          id: 's1',
          version: 1,
          resourceId: 'p1',
          start: '2026-12-07T15:00:00.000Z',
          end: '2026-12-07T23:00:00.000Z',
        }),
      ).rejects.toThrow(message);
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Alguien cambió este turno. Recarga para ver la versión actual.');
  });

  it('rejects a cancel that the server refused, with the overlap message', async () => {
    const message = actionMessage('OCCUPIED');
    vi.mocked(actions.cancelShift).mockResolvedValue({ ok: false, code: 'OCCUPIED', message });
    renderBoard();

    await act(async () => {
      await expect(handler('onDelete')('s1')).rejects.toThrow(message);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Esa persona ya tiene un turno a esa hora.');
  });

  it('asks for a position before creating, and shows the alert when the create is refused', async () => {
    const user = userEvent.setup();
    const message = actionMessage('SHIFT_OVERLAP');
    vi.mocked(actions.createShift).mockResolvedValue({ ok: false, code: 'SHIFT_OVERLAP', message });
    renderBoard();

    let settled: Promise<string> = Promise.resolve('');
    act(() => {
      settled = handler('onCreate')({
        resourceId: 'p1',
        start: '2026-12-08T14:00:00.000Z',
        end: '2026-12-08T22:00:00.000Z',
      }).then(
        () => 'created',
        (error: Error) => error.message,
      ) as Promise<string>;
    });

    const dialog = await screen.findByRole('dialog', { name: copy.newShiftTitle });
    expect(dialog).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: copy.createShift }));

    expect(await settled).toBe(message);
    expect(vi.mocked(actions.createShift)).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: 'r1', resourceId: 'p1', positionId: 'pos-server' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('rejects a discarded create without showing an error', async () => {
    const user = userEvent.setup();
    renderBoard();

    let settled: Promise<string> = Promise.resolve('');
    act(() => {
      settled = handler('onCreate')({
        resourceId: null,
        start: '2026-12-08T14:00:00.000Z',
        end: '2026-12-08T22:00:00.000Z',
      }).then(
        () => 'created',
        (error: Error) => error.message,
      ) as Promise<string>;
    });

    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: copy.discardCreate }));
    expect(await settled).toBe('create discarded');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(actions.createShift).not.toHaveBeenCalled();
  });

  it('links the no-positions alert to the positions screen when no positions exist', async () => {
    render(
      <ScheduleBoard
        restaurantId="r1"
        weekStart="2026-12-07"
        initialShifts={[]}
        staff={staff}
        positions={[]}
        positionsHref="/restaurants/r1/positions"
      />,
    );

    let settled: Promise<string> = Promise.resolve('');
    act(() => {
      settled = handler('onCreate')({ resourceId: 'p1', start: '2026-12-08T14:00:00.000Z', end: '2026-12-08T22:00:00.000Z' }).then(
        () => 'created',
        (error: Error) => error.message,
      ) as Promise<string>;
    });

    expect(await settled).toBe(copy.noPositions);
    expect(screen.getByRole('alert')).toHaveTextContent(copy.noPositions);
    expect(screen.getByRole('link', { name: copy.createPositions })).toHaveAttribute('href', '/restaurants/r1/positions');
    expect(actions.createShift).not.toHaveBeenCalled();
  });

  it('groups each row under the position its person works most, with the no-position label otherwise', () => {
    renderBoard();
    const resources = (captured.props?.resources ?? []) as Array<{ id: string; group?: string }>;
    expect(resources).toEqual([{ id: 'p1', label: 'Ana', group: 'Mesero/a' }]);
  });
});
