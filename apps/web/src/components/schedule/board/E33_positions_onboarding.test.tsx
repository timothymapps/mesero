// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addCommonPositionsAction } from 'components/positions/actions';
import * as boardActions from './actions';
import { ScheduleBoard } from './ScheduleBoard';

// A stateful workforce fake: createPosition stores the position, listPositions returns what is stored (archived included).
const fake = vi.hoisted(() => ({
  store: [] as Array<{ id: string; restaurantId: string; code: string; name: string; archived: boolean }>,
  requireMembership: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: fake.revalidatePath }));

vi.mock('server/authz', () => {
  class AuthzError extends Error {}
  return { AuthzError, requireMembership: fake.requireMembership };
});

vi.mock('server/clients', () => {
  class ServiceError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {}
  const workforce = () => ({
    listPositions: async () => ({ items: [...fake.store] }),
    createPosition: async (_ctx: unknown, body: { restaurantId: string; code: string; name: string }) => {
      const created = { id: `pos-${body.code.toLowerCase()}`, restaurantId: body.restaurantId, code: body.code, name: body.name, archived: false };
      fake.store.push(created);
      return created;
    },
  });
  return {
    ServiceError,
    ServiceUnavailableError,
    restaurantContext: (membership: { userId: string; restaurantId: string }) => ({ userId: membership.userId, tenantId: membership.restaurantId, scopes: [] }),
    workforce,
  };
});

// The widget is replaced by a stub that records the props, so the create callback can be called directly.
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

const R = '11111111-1111-4111-8111-111111111111';
const copy = esPR.owner.schedule;

const staff: StaffDto[] = [{ staffId: 'p1', userId: 'u-ana', displayName: 'Ana', engagement: 'PERMANENT', status: 'ACTIVE' }];

const createdShift: ShiftDto = {
  id: 's-new',
  restaurantId: R,
  staffId: 'p1',
  userId: 'u-ana',
  staffName: 'Ana',
  positionId: 'pos-server',
  positionCode: 'SERVER',
  startAt: '2026-12-08T14:00:00.000Z',
  endAt: '2026-12-08T22:00:00.000Z',
  status: 'DRAFT',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
};

function handler(name: string): (...args: unknown[]) => Promise<unknown> {
  const fn = captured.props?.[name] as ((...args: unknown[]) => Promise<unknown>) | undefined;
  if (!fn) throw new Error(`handler ${name} not rendered`);
  return fn;
}

describe('E33 new restaurant: positions screen then first shift', () => {
  beforeEach(() => {
    window.localStorage.setItem('mesero.schedule.view', 'hours');
    vi.clearAllMocks();
    fake.store.length = 0;
    captured.props = null;
    fake.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER', restaurantId: R, userId: 'u1' } });
    vi.mocked(boardActions.createShift).mockResolvedValue({ ok: true, data: createdShift });
  });
  afterEach(() => cleanup());

  it('E33 owner adds the common positions on a new restaurant, then creates a shift with one of them', async () => {
    const user = userEvent.setup();

    // 1. Nothing exists yet: the owner clicks "Agregar puestos comunes".
    expect(fake.store).toEqual([]);
    const added = await addCommonPositionsAction(null, toForm({ restaurantId: R }));
    expect(added).toEqual({ ok: true, key: 'common', added: 4 });
    const positions = fake.store as unknown as PositionDto[];
    expect(positions.map((p) => p.code)).toEqual(['SERVER', 'BARTENDER', 'COOK', 'HOST']);
    const serverId = positions.find((p) => p.code === 'SERVER')?.id;
    expect(serverId).toBe('pos-server');

    // 2. The schedule board now has positions, so a drag on the grid asks for one and creates the shift.
    render(<ScheduleBoard restaurantId={R} weekStart="2026-12-07" initialShifts={[]} staff={staff} positions={positions} />);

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

    await screen.findByRole('dialog', { name: copy.newShiftTitle });
    await user.click(screen.getByRole('button', { name: copy.createShift }));

    expect(await settled).toBe('created');
    expect(vi.mocked(boardActions.createShift)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(boardActions.createShift)).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: R, resourceId: 'p1', positionId: serverId }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

function toForm(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
