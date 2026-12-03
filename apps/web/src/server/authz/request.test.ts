// The request-bound helpers: identity from the (mocked) session, roles from the DB on every request (E8).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
}));
vi.mock('server-only', () => ({}));
vi.mock(import('../../lib/db'), async (importOriginal) => ({
  ...(await importOriginal()),
  db: () => state.prisma,
}));
vi.mock('../../lib/session', () => ({ getSession: async () => state.session }));

const { requireMembership, requireOwner, revealPhone } = await import('./index');

const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('request-bound authz', () => {
  let t: CoreTestDb;
  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
    for (const id of ['own', 'mgr']) {
      await t.prisma.user.create({ data: { id, name: id, email: `${id}@t.invalid` } });
    }
    await t.prisma.restaurant.create({ data: { id: 'r1', name: 'R', slug: 'r1', townCode: 'PONCE' } });
    await t.prisma.membership.createMany({
      data: [
        { userId: 'own', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' },
        { userId: 'mgr', restaurantId: 'r1', role: 'MANAGER', status: 'ACTIVE' },
      ],
    });
  });
  afterAll(async () => {
    await t?.close();
  });

  const as = (id: string | null) => {
    state.session = id ? { id, name: id, phoneVerified: true, isPlatformAdmin: false } : null;
  };

  it('no session → UNAUTHENTICATED', async () => {
    as(null);
    await expect(requireMembership('r1')).rejects.toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    await expect(revealPhone('r1', 'mgr')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('requireOwner: owner passes, manager is forbidden', async () => {
    as('own');
    await expect(requireOwner('r1')).resolves.toMatchObject({ membership: { role: 'OWNER' } });
    as('mgr');
    await expect(requireOwner('r1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('E8_fired_manager_with_same_session_is_denied_next_request', async () => {
    as('mgr');
    await expect(requireMembership('r1', ['OWNER', 'MANAGER'])).resolves.toBeTruthy();
    await t.prisma.membership.updateMany({ where: { userId: 'mgr' }, data: { status: 'ENDED' } });
    // Same session cookie, new request (React cache() is per request; outside a render it doesn't memoize).
    await expect(requireMembership('r1', ['OWNER', 'MANAGER'])).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
