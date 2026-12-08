import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import type { ShiftDto } from '@mesero/contracts';
import { copyPreviousWeek, createShift, moveShift, publishWeek, resizeShift, cancelShift } from './actions';

const h = vi.hoisted(() => ({
  requireUser: vi.fn(),
  requireMembership: vi.fn(),
  client: {
    getShift: vi.fn(),
    createShift: vi.fn(),
    updateShift: vi.fn(),
    assignShift: vi.fn(),
    unassignShift: vi.fn(),
    cancelShift: vi.fn(),
    listShifts: vi.fn(),
    publishShifts: vi.fn(),
  },
}));

vi.mock('../../../lib/session', () => ({ requireUser: h.requireUser }));

vi.mock('../../../server/authz', () => {
  class AuthzError extends Error {
    readonly code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return { AuthzError, requireMembership: h.requireMembership };
});

vi.mock('../../../server/clients', () => {
  class ServiceError extends Error {
    readonly code: string;
    constructor(
      readonly service: string,
      readonly status: number,
      code: string,
      readonly detail?: string,
    ) {
      super(`${service} ${status} ${code}`);
      this.code = code;
    }
  }
  class ServiceUnavailableError extends Error {}
  return {
    ServiceError,
    ServiceUnavailableError,
    restaurantContext: (m: { userId: string; restaurantId: string }) => ({
      userId: m.userId,
      tenantId: m.restaurantId,
      scopes: ['shifts:write'],
    }),
    workforce: () => h.client,
  };
});

// Imported after the mocks so these are the mocked classes the actions check with instanceof.
import { AuthzError } from '../../../server/authz';
import { ServiceError, ServiceUnavailableError } from '../../../server/clients';

const RESTAURANT = 'r1';
const copy = esPR.owner.schedule.actionErrors;

function shift(overrides: Partial<ShiftDto> = {}): ShiftDto {
  return {
    id: 's1',
    restaurantId: RESTAURANT,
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
    version: 3,
    ...overrides,
  };
}

const createInput = {
  restaurantId: RESTAURANT,
  resourceId: 'p1',
  positionId: 'pos-server',
  start: '2026-12-07T14:00:00.000Z',
  end: '2026-12-07T22:00:00.000Z',
};

function clientCalls(): number {
  return Object.values(h.client).reduce((n, fn) => n + fn.mock.calls.length, 0);
}

describe('schedule server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const fn of Object.values(h.client)) fn.mockReset();
    h.requireUser.mockResolvedValue({ id: 'u1', name: 'Dueña', phoneVerified: false, isPlatformAdmin: false });
    h.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER' } });
  });

  describe('authorization', () => {
    it('makes no client call when the membership check throws', async () => {
      h.requireMembership.mockRejectedValue(new AuthzError('FORBIDDEN'));
      const result = await createShift(createInput);
      expect(result).toEqual({ ok: false, code: 'FORBIDDEN', message: esPR.owner.schedule.actionErrors.forbidden });
      expect(clientCalls()).toBe(0);
    });

    it('returns NOT_FOUND for a restaurant the user is not a member of, and makes no client call', async () => {
      h.requireMembership.mockRejectedValue(new AuthzError('NOT_FOUND'));
      const result = await publishWeek(RESTAURANT, '2026-12-07');
      expect(result).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(clientCalls()).toBe(0);
    });

    it('checks the membership with the restaurant id and the owner and manager roles', async () => {
      h.client.createShift.mockResolvedValue(shift({ id: 'new' }));
      await createShift(createInput);
      expect(h.requireMembership).toHaveBeenCalledWith(RESTAURANT, ['OWNER', 'MANAGER']);
    });
  });

  describe('input validation', () => {
    it('rejects an invalid restaurant id without calling the client', async () => {
      const result = await createShift({ ...createInput, restaurantId: '' });
      expect(result).toMatchObject({ ok: false, code: 'INVALID' });
      expect(clientCalls()).toBe(0);
    });

    it('rejects a malformed time without calling the client', async () => {
      const result = await createShift({ ...createInput, start: 'mañana a las 2' });
      expect(result).toMatchObject({ ok: false, code: 'INVALID' });
      expect(clientCalls()).toBe(0);
    });

    it('rejects a move whose end is not after its start, without calling the client', async () => {
      const result = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: 'p1',
        start: '2026-12-07T22:00:00.000Z',
        end: '2026-12-07T14:00:00.000Z',
      });
      expect(result).toMatchObject({ ok: false, code: 'INVALID' });
      expect(clientCalls()).toBe(0);
    });

    it('rejects an invalid shift id or version without calling the client', async () => {
      const badId = await cancelShift({ restaurantId: RESTAURANT, id: '' });
      const badVersion = await resizeShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 0,
        start: '2026-12-07T14:00:00.000Z',
        end: '2026-12-07T22:00:00.000Z',
      });
      expect(badId).toMatchObject({ ok: false, code: 'INVALID' });
      expect(badVersion).toMatchObject({ ok: false, code: 'INVALID' });
      expect(clientCalls()).toBe(0);
    });

    it('rejects a week start that is not a Monday date key', async () => {
      const result = await publishWeek(RESTAURANT, '2026-12-09');
      expect(result).toMatchObject({ ok: false, code: 'INVALID' });
      expect(clientCalls()).toBe(0);
    });
  });

  describe('shift ownership', () => {
    it('refuses a shift that belongs to another restaurant and changes nothing', async () => {
      h.client.getShift.mockResolvedValue(shift({ restaurantId: 'other-restaurant' }));
      const result = await resizeShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        start: '2026-12-07T14:00:00.000Z',
        end: '2026-12-07T23:00:00.000Z',
      });
      expect(result).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(h.client.updateShift).not.toHaveBeenCalled();
      expect(h.client.cancelShift).not.toHaveBeenCalled();
    });

    it('refuses to cancel a shift from another restaurant', async () => {
      h.client.getShift.mockResolvedValue(shift({ restaurantId: 'other-restaurant' }));
      const result = await cancelShift({ restaurantId: RESTAURANT, id: 's1' });
      expect(result).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(h.client.cancelShift).not.toHaveBeenCalled();
    });
  });

  describe('error codes', () => {
    const cases: Array<[string, unknown, string]> = [
      ['SHIFT_OVERLAP', new ServiceError('workforce', 409, 'SHIFT_OVERLAP'), copy.overlap],
      ['OCCUPIED', new ServiceError('workforce', 409, 'OCCUPIED'), copy.overlap],
      ['CONFLICT', new ServiceError('workforce', 409, 'CONFLICT'), copy.conflict],
      ['UNAVAILABLE', new ServiceUnavailableError('workforce', 'timeout'), copy.unavailable],
      ['NOT_FOUND', new ServiceError('workforce', 404, 'NOT_FOUND'), copy.notFound],
      ['BEYOND_HORIZON', new ServiceError('workforce', 422, 'BEYOND_HORIZON'), copy.beyondHorizon],
      ['INTERNAL', new ServiceError('workforce', 500, 'INTERNAL', 'stack trace detail'), copy.generic],
    ];

    it.each(cases)('maps %s to its Spanish message', async (_label, error, message) => {
      h.client.createShift.mockRejectedValue(error);
      const result = await createShift(createInput);
      expect(result).toEqual(expect.objectContaining({ ok: false, message }));
    });

    it('uses the exact Spanish copy for overlap, conflict and outage', async () => {
      h.client.createShift.mockRejectedValueOnce(new ServiceError('workforce', 409, 'SHIFT_OVERLAP'));
      expect(await createShift(createInput)).toMatchObject({ message: 'Esa persona ya tiene un turno a esa hora.' });
      h.client.createShift.mockRejectedValueOnce(new ServiceError('workforce', 409, 'CONFLICT'));
      expect(await createShift(createInput)).toMatchObject({
        message: 'Alguien cambió este turno. Recarga para ver la versión actual.',
      });
      h.client.createShift.mockRejectedValueOnce(new ServiceUnavailableError('workforce', 'down'));
      expect(await createShift(createInput)).toMatchObject({
        message: 'El horario no está disponible ahora. Intenta de nuevo en unos minutos.',
      });
    });

    it('never returns raw service text', async () => {
      h.client.createShift.mockRejectedValue(new ServiceError('workforce', 500, 'INTERNAL', 'secret detail'));
      const result = await createShift(createInput);
      expect(JSON.stringify(result)).not.toContain('secret detail');
    });
  });

  describe('moveShift', () => {
    it('re-reads the shift, then runs the follow-up with the version the patch returned', async () => {
      const current = shift();
      const moved = shift({ startAt: '2026-12-07T15:00:00.000Z', endAt: '2026-12-07T23:00:00.000Z', version: 4 });
      const reassigned = shift({
        ...moved,
        staffId: 'p2',
        staffName: 'Luis',
        version: 5,
      });
      h.client.getShift.mockResolvedValue(current);
      h.client.updateShift.mockResolvedValue(moved);
      h.client.unassignShift.mockResolvedValue(shift({ ...moved, staffId: null, version: 5 }));
      h.client.assignShift.mockResolvedValue({ ...reassigned, version: 6 });

      const result = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: 'p2',
        start: '2026-12-07T15:00:00.000Z',
        end: '2026-12-07T23:00:00.000Z',
      });

      expect(result).toEqual({ ok: true, data: { ...reassigned, version: 6 } });
      expect(h.client.updateShift.mock.calls[0]?.[2]).toMatchObject({ version: 3 });
      expect(h.client.unassignShift.mock.calls[0]?.[2]).toEqual({ version: 4 });
      expect(h.client.assignShift.mock.calls[0]?.[2]).toMatchObject({ version: 5, staffId: 'p2' });
    });

    it('person to another person, same time (Sugeridos "Asignar"): unassigns, then assigns with that version', async () => {
      const current = shift();
      const open = shift({ staffId: null, staffName: null, version: 4 });
      const reassigned = shift({ staffId: 'p2', staffName: 'Luis', version: 5 });
      h.client.getShift.mockResolvedValue(current);
      h.client.unassignShift.mockResolvedValue(open);
      h.client.assignShift.mockResolvedValue(reassigned);

      const result = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: 'p2',
        start: current.startAt,
        end: current.endAt,
      });

      expect(result).toEqual({ ok: true, data: reassigned });
      expect(h.client.unassignShift.mock.calls[0]?.[2]).toEqual({ version: 3 });
      expect(h.client.assignShift.mock.calls[0]?.[2]).toEqual({ version: 4, staffId: 'p2' });
      expect(h.client.unassignShift.mock.invocationCallOrder[0]).toBeLessThan(
        h.client.assignShift.mock.invocationCallOrder[0] ?? 0,
      );
    });

    it('an open shift onto a person assigns directly, with no unassign', async () => {
      const open = shift({ staffId: null, staffName: null });
      const assigned = shift({ staffId: 'p2', staffName: 'Luis', version: 4 });
      h.client.getShift.mockResolvedValue(open);
      h.client.assignShift.mockResolvedValue(assigned);

      const result = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: 'p2',
        start: open.startAt,
        end: open.endAt,
      });

      expect(result).toEqual({ ok: true, data: assigned });
      expect(h.client.unassignShift).not.toHaveBeenCalled();
      expect(h.client.assignShift.mock.calls[0]?.[2]).toEqual({ version: 3, staffId: 'p2' });
    });

    it('returns the re-fetched shift when the reassign-and-move follow-up fails', async () => {
      const current = shift();
      const moved = shift({ startAt: '2026-12-07T15:00:00.000Z', endAt: '2026-12-07T23:00:00.000Z', version: 4 });
      const latest = shift({ ...moved, version: 4, staffId: 'p1' });
      h.client.getShift.mockResolvedValueOnce(current).mockResolvedValueOnce(latest);
      h.client.updateShift.mockResolvedValue(moved);
      h.client.unassignShift.mockResolvedValue(shift({ ...moved, staffId: null, version: 5 }));
      h.client.assignShift.mockRejectedValue(new ServiceError('workforce', 409, 'CONFLICT'));

      const result = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: 'p2',
        start: '2026-12-07T15:00:00.000Z',
        end: '2026-12-07T23:00:00.000Z',
      });

      expect(result).toEqual({
        ok: false,
        code: 'CONFLICT',
        message: copy.conflict,
        shift: latest,
      });
      expect(h.client.getShift).toHaveBeenCalledTimes(2);
    });

    it('changes the position first (shift editor), then moves with the version that patch returned', async () => {
      const current = shift();
      const repositioned = shift({ positionId: 'pos-cook', positionCode: 'COOK', version: 4 });
      const moved = shift({ ...repositioned, startAt: '2026-12-07T15:00:00.000Z', endAt: '2026-12-07T23:00:00.000Z', version: 5 });
      h.client.getShift.mockResolvedValue(current);
      h.client.updateShift.mockResolvedValueOnce(repositioned).mockResolvedValueOnce(moved);

      const result = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: current.staffId,
        start: '2026-12-07T15:00:00.000Z',
        end: '2026-12-07T23:00:00.000Z',
        positionId: 'pos-cook',
      });

      expect(result).toEqual({ ok: true, data: moved });
      expect(h.client.updateShift.mock.calls[0]?.[2]).toEqual({ version: 3, positionId: 'pos-cook' });
      expect(h.client.updateShift.mock.calls[1]?.[2]).toMatchObject({ version: 4, startAt: '2026-12-07T15:00:00.000Z' });
    });

    it('leaves the position alone when it is unchanged, and refuses a malformed one', async () => {
      const current = shift();
      h.client.getShift.mockResolvedValue(current);
      const same = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: current.staffId,
        start: current.startAt,
        end: current.endAt,
        positionId: current.positionId,
      });
      expect(same).toEqual({ ok: true, data: current });
      expect(h.client.updateShift).not.toHaveBeenCalled();
      const bad = await moveShift({
        restaurantId: RESTAURANT,
        id: 's1',
        version: 3,
        resourceId: null,
        start: current.startAt,
        end: current.endAt,
        positionId: '',
      });
      expect(bad).toMatchObject({ ok: false, code: 'INVALID' });
    });
  });

  describe('copyPreviousWeek', () => {
    // The copy rules depend on "today" (past days, the 3-month horizon). Pinned to Sat 5 Dec 2026 so the fixtures
    // below stay valid whatever the real date is; restored after each test.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-05T15:00:00.000Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('copies the previous week seven days later and opens a copy that would overlap', async () => {
      h.client.listShifts.mockResolvedValue({
        items: [
          shift({ id: 'a', staffId: 'p1', startAt: '2026-11-30T14:00:00.000Z', endAt: '2026-11-30T22:00:00.000Z' }),
          shift({ id: 'b', staffId: 'p2', positionCode: 'COOK', positionId: 'pos-cook', startAt: '2026-12-01T14:00:00.000Z', endAt: '2026-12-01T22:00:00.000Z' }),
          shift({ id: 'x', staffId: 'p3', status: 'CANCELLED', startAt: '2026-12-02T14:00:00.000Z', endAt: '2026-12-02T22:00:00.000Z' }),
        ],
        nextCursor: undefined,
      });
      h.client.createShift.mockImplementation(async (_ctx: unknown, body: { staffId?: string; startAt: string }) => {
        if (body.staffId === 'p2') throw new ServiceError('workforce', 409, 'OCCUPIED');
        return shift({ id: `copy-${body.startAt}`, startAt: body.startAt, staffId: body.staffId ?? null });
      });

      const result = await copyPreviousWeek(RESTAURANT, '2026-12-07');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.data).toMatchObject({ created: 1, openedBecauseBusy: 1, failed: 0, truncated: false });
      expect(result.data.shifts).toHaveLength(2);

      const calls = h.client.createShift.mock.calls.map((c) => c[1]);
      expect(calls).toHaveLength(3); // the cancelled shift is not copied
      expect(calls[0]).toMatchObject({
        restaurantId: RESTAURANT,
        staffId: 'p1',
        startAt: '2026-12-07T14:00:00.000Z',
        endAt: '2026-12-07T22:00:00.000Z',
        source: 'SCHEDULE',
      });
      const openCopies = calls.filter((body) => body.startAt === '2026-12-08T14:00:00.000Z' && !('staffId' in body));
      expect(openCopies).toHaveLength(1);
    });

    it('T1503: a copy that would start past the 3-month horizon is skipped and counted, never sent', async () => {
      // Today is in Dec 2026, so the horizon ends on 2027-03-05 (Puerto Rico). The 2027-03-01 Monday shift would copy to Mar 8.
      h.client.listShifts.mockResolvedValue({
        items: [
          shift({ id: 'near', staffId: 'p1', startAt: '2027-02-24T14:00:00.000Z', endAt: '2027-02-24T22:00:00.000Z' }),
          shift({ id: 'far', staffId: 'p2', startAt: '2027-03-01T14:00:00.000Z', endAt: '2027-03-01T22:00:00.000Z' }),
        ],
        nextCursor: undefined,
      });
      h.client.createShift.mockImplementation(async (_ctx: unknown, body: { staffId?: string; startAt: string }) =>
        shift({ id: `copy-${body.startAt}`, startAt: body.startAt, staffId: body.staffId ?? null }),
      );

      const result = await copyPreviousWeek(RESTAURANT, '2027-03-01');

      expect(result).toMatchObject({ ok: true, data: { created: 1, failed: 0, skippedBeyondHorizon: 1 } });
      const sent = h.client.createShift.mock.calls.map((c) => c[1]);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ startAt: '2027-03-03T14:00:00.000Z' });
    });

    it('T1504: a copy that would fall on a day already past (Puerto Rico time) is skipped and counted; today is still copied', async () => {
      // Wed 9 Dec 2026, 10:00 a.m. in Puerto Rico. Copies land Mon 7 and Tue 8 (past), Wed 9 (today) and Thu 10.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-09T14:00:00.000Z'));
      try {
        h.client.listShifts.mockResolvedValue({
          items: [
            shift({ id: 'mon', staffId: 'p1', startAt: '2026-11-30T14:00:00.000Z', endAt: '2026-11-30T22:00:00.000Z' }),
            shift({ id: 'tue', staffId: 'p1', startAt: '2026-12-01T14:00:00.000Z', endAt: '2026-12-01T22:00:00.000Z' }),
            shift({ id: 'wed', staffId: 'p1', startAt: '2026-12-02T14:00:00.000Z', endAt: '2026-12-02T22:00:00.000Z' }),
            shift({ id: 'thu', staffId: 'p1', startAt: '2026-12-03T14:00:00.000Z', endAt: '2026-12-03T22:00:00.000Z' }),
          ],
          nextCursor: undefined,
        });
        h.client.createShift.mockImplementation(async (_ctx: unknown, body: { staffId?: string; startAt: string }) =>
          shift({ id: `copy-${body.startAt}`, startAt: body.startAt, staffId: body.staffId ?? null }),
        );

        const result = await copyPreviousWeek(RESTAURANT, '2026-12-07');

        expect(result).toMatchObject({ ok: true, data: { created: 2, failed: 0, skippedPast: 2, skippedBeyondHorizon: 0 } });
        const sent = h.client.createShift.mock.calls.map((c) => c[1].startAt);
        expect(sent.sort()).toEqual(['2026-12-09T14:00:00.000Z', '2026-12-10T14:00:00.000Z']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('reads the previous week with the restaurant bounds', async () => {
      h.client.listShifts.mockResolvedValue({ items: [], nextCursor: undefined });
      const result = await copyPreviousWeek(RESTAURANT, '2026-12-07');
      expect(result).toEqual({
        ok: true,
        data: { created: 0, openedBecauseBusy: 0, failed: 0, truncated: false, skippedBeyondHorizon: 0, skippedPast: 0, shifts: [] },
      });
      expect(h.client.listShifts.mock.calls[0]?.[1]).toMatchObject({
        restaurantId: RESTAURANT,
        from: '2026-11-30T04:00:00.000Z',
        to: '2026-12-07T04:00:00.000Z',
      });
    });
  });

  describe('publishWeek', () => {
    it('publishes the Monday-to-Monday bounds in the restaurant zone', async () => {
      h.client.publishShifts.mockResolvedValue({ published: [shift({ status: 'PUBLISHED' })] });
      const result = await publishWeek(RESTAURANT, '2026-12-07');
      expect(result.ok).toBe(true);
      expect(h.client.publishShifts.mock.calls[0]?.[1]).toEqual({
        restaurantId: RESTAURANT,
        from: '2026-12-07T04:00:00.000Z',
        to: '2026-12-14T04:00:00.000Z',
      });
    });

    it('gives each call a fresh idempotency key', async () => {
      h.client.publishShifts.mockResolvedValue({ published: [] });
      await publishWeek(RESTAURANT, '2026-12-07');
      await publishWeek(RESTAURANT, '2026-12-07');
      const [first, second] = h.client.publishShifts.mock.calls.map((c) => c[2]);
      expect(typeof first).toBe('string');
      expect(first).not.toBe(second);
    });
  });
});

describe('copyKey (T501 review)', () => {
  it('is a stable UUID per restaurant, source, week and mode', async () => {
    const { copyKey } = await import('./copy-key');
    const { IdempotencyKey } = await import('@mesero/contracts');
    const a = copyKey('r1', 's1', '2027-03-01', 'staffed');
    expect(copyKey('r1', 's1', '2027-03-01', 'staffed')).toBe(a);
    expect(IdempotencyKey.safeParse(a).success).toBe(true);
    expect(copyKey('r1', 's1', '2027-03-01', 'open')).not.toBe(a);
    expect(copyKey('r1', 's1', '2027-03-08', 'staffed')).not.toBe(a);
    expect(copyKey('r2', 's1', '2027-03-01', 'staffed')).not.toBe(a);
  });
});
