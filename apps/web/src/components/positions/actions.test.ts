import { beforeEach, describe, expect, it, vi } from 'vitest';
import { positionResultMessage } from './messages';

const m = vi.hoisted(() => ({
  requireMembership: vi.fn(),
  listPositions: vi.fn(),
  createPosition: vi.fn(),
  updatePosition: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }));

vi.mock('server/authz', () => {
  class AuthzError extends Error {}
  return { AuthzError, requireMembership: m.requireMembership };
});

vi.mock('server/clients', () => {
  class ServiceError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {}
  return {
    ServiceError,
    ServiceUnavailableError,
    restaurantContext: (membership: { userId: string; restaurantId: string }) => ({ userId: membership.userId, tenantId: membership.restaurantId, scopes: [] }),
    workforce: () => ({
      listPositions: m.listPositions,
      createPosition: m.createPosition,
      updatePosition: m.updatePosition,
    }),
  };
});

import { ServiceError, ServiceUnavailableError } from 'server/clients';
import { AuthzError } from 'server/authz';
import { addCommonPositionsAction, createPositionAction, renamePositionAction, setPositionArchivedAction } from './actions';

const R = '11111111-1111-4111-8111-111111111111';
const P = '22222222-2222-4222-8222-222222222222';
const CTX = { userId: 'u1', tenantId: R, scopes: [] };

const serviceError = (code: string): Error => new (ServiceError as unknown as new (code: string) => Error)(code);
const unavailableError = (): Error => new (ServiceUnavailableError as unknown as new () => Error)();

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

const pos = (over: Partial<{ id: string; code: string; name: string; archived: boolean }>) => ({
  id: P,
  restaurantId: R,
  code: 'SERVER',
  name: 'Mesero/a',
  archived: false,
  ...over,
});

describe('positions actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireMembership.mockResolvedValue({ user: { id: 'u1' }, membership: { role: 'OWNER', restaurantId: R, userId: 'u1' } });
    m.listPositions.mockResolvedValue({ items: [] });
    m.createPosition.mockResolvedValue(pos({}));
    m.updatePosition.mockResolvedValue(pos({}));
  });

  describe('createPositionAction', () => {
    it('creates the position with the code and name, and revalidates the screen', async () => {
      const res = await createPositionAction(null, form({ restaurantId: R, code: 'BUSSER', name: 'Ayudante de sala' }));
      expect(res).toEqual({ ok: true, key: 'created' });
      expect(m.requireMembership).toHaveBeenCalledWith(R, ['OWNER', 'MANAGER']);
      expect(m.createPosition).toHaveBeenCalledWith(CTX, { restaurantId: R, code: 'BUSSER', name: 'Ayudante de sala' });
      expect(m.revalidatePath).toHaveBeenCalledWith(`/restaurants/${R}/positions`);
    });

    it('maps a duplicate (CONFLICT) to the Spanish message', async () => {
      m.createPosition.mockRejectedValueOnce(serviceError('CONFLICT'));
      const res = await createPositionAction(null, form({ restaurantId: R, code: 'SERVER', name: 'Mesero/a' }));
      expect(res).toEqual({ ok: false, code: 'CONFLICT' });
      expect(positionResultMessage(res)).toBe('Ya existe un puesto con ese nombre.');
    });

    it('returns UNAVAILABLE when the service is down', async () => {
      m.createPosition.mockRejectedValueOnce(unavailableError());
      const res = await createPositionAction(null, form({ restaurantId: R, code: 'SERVER', name: 'Mesero/a' }));
      expect(positionResultMessage(res)).toBe('No pudimos completar la acción ahora. Intenta de nuevo.');
    });

    it('rejects an unknown code or an empty name before any call', async () => {
      expect(await createPositionAction(null, form({ restaurantId: R, code: 'CHEF', name: 'Chef' }))).toEqual({ ok: false, code: 'VALIDATION' });
      expect(await createPositionAction(null, form({ restaurantId: R, code: 'SERVER', name: '   ' }))).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.createPosition).not.toHaveBeenCalled();
    });

    it('refuses a STAFF member or a non-member (AuthzError)', async () => {
      m.requireMembership.mockRejectedValueOnce(new AuthzError('FORBIDDEN'));
      expect(await createPositionAction(null, form({ restaurantId: R, code: 'SERVER', name: 'Mesero/a' }))).toEqual({ ok: false, code: 'FORBIDDEN' });
      m.requireMembership.mockRejectedValueOnce(new AuthzError('NOT_FOUND'));
      expect(await createPositionAction(null, form({ restaurantId: R, code: 'SERVER', name: 'Mesero/a' }))).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(m.createPosition).not.toHaveBeenCalled();
    });
  });

  describe('addCommonPositionsAction', () => {
    it('creates Mesero/a, Bartender, Cocinero/a and Anfitrión/a with the Spanish labels', async () => {
      const res = await addCommonPositionsAction(null, form({ restaurantId: R }));
      expect(res).toEqual({ ok: true, key: 'common', added: 4 });
      expect(m.listPositions).toHaveBeenCalledWith(CTX, { restaurantId: R, includeArchived: true });
      expect(m.createPosition.mock.calls.map((c) => c[1])).toEqual([
        { restaurantId: R, code: 'SERVER', name: 'Mesero/a' },
        { restaurantId: R, code: 'BARTENDER', name: 'Bartender' },
        { restaurantId: R, code: 'COOK', name: 'Cocinero/a' },
        { restaurantId: R, code: 'HOST', name: 'Anfitrión/a' },
      ]);
    });

    it('is idempotent: a second click, after the first created them, creates nothing', async () => {
      await addCommonPositionsAction(null, form({ restaurantId: R }));
      const created = m.createPosition.mock.calls.map((c) => pos({ code: c[1].code, name: c[1].name }));
      m.createPosition.mockClear();
      m.listPositions.mockResolvedValueOnce({ items: created });

      const res = await addCommonPositionsAction(null, form({ restaurantId: R }));
      expect(res).toEqual({ ok: true, key: 'common', added: 0 });
      expect(m.createPosition).not.toHaveBeenCalled();
      expect(positionResultMessage(res)).toBe('Ya tienes todos los puestos comunes.');
    });

    it('skips an archived position with the same code and name (does not duplicate or restore it)', async () => {
      m.listPositions.mockResolvedValueOnce({ items: [pos({ code: 'SERVER', name: 'Mesero/a', archived: true })] });
      const res = await addCommonPositionsAction(null, form({ restaurantId: R }));
      expect(res).toEqual({ ok: true, key: 'common', added: 3 });
      expect(m.createPosition.mock.calls.map((c) => c[1].code)).not.toContain('SERVER');
      expect(m.updatePosition).not.toHaveBeenCalled();
    });

    it('treats a CONFLICT on one create as already present and keeps going', async () => {
      m.createPosition.mockRejectedValueOnce(serviceError('CONFLICT'));
      const res = await addCommonPositionsAction(null, form({ restaurantId: R }));
      expect(res).toEqual({ ok: true, key: 'common', added: 3 });
    });

    it('returns the failure code when listing fails', async () => {
      m.listPositions.mockRejectedValueOnce(unavailableError());
      const res = await addCommonPositionsAction(null, form({ restaurantId: R }));
      expect(res).toEqual({ ok: false, code: 'UNAVAILABLE' });
      expect(positionResultMessage(res)).toBe('No pudimos completar la acción ahora. Intenta de nuevo.');
    });

    it('refuses a non-manager', async () => {
      m.requireMembership.mockRejectedValueOnce(new AuthzError('FORBIDDEN'));
      expect(await addCommonPositionsAction(null, form({ restaurantId: R }))).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(m.listPositions).not.toHaveBeenCalled();
    });
  });

  describe('renamePositionAction', () => {
    it('sends { name } to updatePosition for the position', async () => {
      const res = await renamePositionAction(null, form({ restaurantId: R, positionId: P, name: '  Barra  ' }));
      expect(res).toEqual({ ok: true, key: 'renamed' });
      expect(m.updatePosition).toHaveBeenCalledWith(CTX, P, { name: 'Barra' });
    });

    it('maps a duplicate name to the Spanish message', async () => {
      m.updatePosition.mockRejectedValueOnce(serviceError('CONFLICT'));
      const res = await renamePositionAction(null, form({ restaurantId: R, positionId: P, name: 'Bartender' }));
      expect(positionResultMessage(res)).toBe('Ya existe un puesto con ese nombre.');
    });

    it('rejects a missing position id or an empty name before any call', async () => {
      expect(await renamePositionAction(null, form({ restaurantId: R, name: 'Barra' }))).toEqual({ ok: false, code: 'VALIDATION' });
      expect(await renamePositionAction(null, form({ restaurantId: R, positionId: P, name: '' }))).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.updatePosition).not.toHaveBeenCalled();
    });
  });

  describe('setPositionArchivedAction', () => {
    it('archives with { archived: true }', async () => {
      const res = await setPositionArchivedAction(null, form({ restaurantId: R, positionId: P, archived: 'true' }));
      expect(res).toEqual({ ok: true, key: 'archived' });
      expect(m.updatePosition).toHaveBeenCalledWith(CTX, P, { archived: true });
      expect(m.revalidatePath).toHaveBeenCalledWith(`/restaurants/${R}/positions`);
    });

    it('restores with { archived: false }', async () => {
      const res = await setPositionArchivedAction(null, form({ restaurantId: R, positionId: P, archived: 'false' }));
      expect(res).toEqual({ ok: true, key: 'restored' });
      expect(m.updatePosition).toHaveBeenCalledWith(CTX, P, { archived: false });
    });

    it('rejects any other flag value before any call', async () => {
      expect(await setPositionArchivedAction(null, form({ restaurantId: R, positionId: P, archived: 'yes' }))).toEqual({ ok: false, code: 'VALIDATION' });
      expect(m.updatePosition).not.toHaveBeenCalled();
    });

    it('refuses a non-manager', async () => {
      m.requireMembership.mockRejectedValueOnce(new AuthzError('FORBIDDEN'));
      expect(await setPositionArchivedAction(null, form({ restaurantId: R, positionId: P, archived: 'true' }))).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(m.updatePosition).not.toHaveBeenCalled();
    });
  });
});
