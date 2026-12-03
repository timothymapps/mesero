import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../test/core-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
}));
vi.mock('server-only', () => ({}));
vi.mock(import('../lib/db'), async (orig) => ({ ...(await orig()), db: () => state.prisma }));
vi.mock('../lib/session', () => ({ getSession: async () => state.session }));

const { revealPhoneAction } = await import('./contact');
const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('revealPhoneAction', () => {
  let t: CoreTestDb;
  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
    await t.prisma.user.createMany({
      data: [
        { id: 'own', name: 'o', email: 'o@t.invalid' },
        { id: 'mgr', name: 'm', email: 'm@t.invalid' },
        { id: 'w', name: 'w', email: 'w@t.invalid', phoneNumber: '+17875550142', phoneNumberVerified: true },
      ],
    });
    await t.prisma.restaurant.create({ data: { id: 'r1', name: 'R', slug: 'r1', townCode: 'PONCE' } });
    await t.prisma.membership.createMany({
      data: [
        { userId: 'own', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' },
        { userId: 'mgr', restaurantId: 'r1', role: 'MANAGER', status: 'ACTIVE' },
        { id: 'mw', userId: 'w', restaurantId: 'r1', role: 'STAFF', status: 'ACTIVE' },
      ],
    });
    await t.prisma.contactGrant.create({ data: { restaurantId: 'r1', workerUserId: 'w', reason: 'HIRE', sourceId: 'mw' } });
  });
  afterAll(async () => {
    await t?.close();
  });
  const as = (id: string | null) => {
    state.session = id ? { id, name: id, phoneVerified: true, isPlatformAdmin: false } : null;
  };

  it('owner gets the phone; one access log row', async () => {
    as('own');
    expect(await revealPhoneAction({ restaurantId: 'r1', workerUserId: 'w' })).toEqual({ ok: true, phoneE164: '+17875550142' });
    expect(await t.prisma.contactAccessLog.count()).toBe(1);
  });

  it.each([['mgr'], ['w'], [null]])('%s gets a uniform refusal', async (who) => {
    as(who);
    expect(await revealPhoneAction({ restaurantId: 'r1', workerUserId: 'w' })).toEqual({ ok: false });
  });

  it('bad input is refused', async () => {
    as('own');
    expect(await revealPhoneAction({ restaurantId: 'r1' })).toEqual({ ok: false });
  });
});
