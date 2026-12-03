// Owner actions against real Postgres: session-bound identity, DB-backed roles, invite token storage.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../test/core-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
}));
vi.mock('server-only', () => ({}));
vi.mock(import('lib/db'), async (importOriginal) => ({
  ...(await importOriginal()),
  db: () => state.prisma,
}));
vi.mock('lib/session', () => ({ getSession: async () => state.session }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

const { createInvite, createRestaurant, revokeInvite, updateRestaurant } = await import('./restaurants');

const run = CORE_TEST_DB_URL ? describe : describe.skip;

const validCreate = {
  name: 'Café Ñandú  #1!',
  townCode: 'PONCE',
  addressLine: 'Calle Marina 1',
  description: 'Comida criolla',
  tipPolicy: 'POOLED',
  tipNote: 'Se reparte cada viernes',
};

run('owner restaurant actions', () => {
  let t: CoreTestDb;

  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
    for (const id of ['own', 'stf', 'out']) {
      await t.prisma.user.create({ data: { id, name: id, email: `${id}@t.invalid` } });
    }
    await t.prisma.restaurant.create({ data: { id: 'r1', name: 'R1', slug: 'r1', townCode: 'PONCE' } });
    await t.prisma.restaurant.create({ data: { id: 'r2', name: 'R2', slug: 'r2', townCode: 'PONCE' } });
    await t.prisma.membership.createMany({
      data: [
        { userId: 'own', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' },
        { userId: 'stf', restaurantId: 'r1', role: 'STAFF', status: 'ACTIVE' },
        { userId: 'own', restaurantId: 'r2', role: 'OWNER', status: 'ACTIVE' },
      ],
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  const as = (id: string | null) => {
    state.session = id ? { id, name: id, phoneVerified: true, isPlatformAdmin: false } : null;
  };

  it('createRestaurant without a session fails and creates nothing', async () => {
    as(null);
    const before = await t.prisma.restaurant.count();
    const result = await createRestaurant(validCreate);
    expect(result).toMatchObject({ ok: false });
    expect(await t.prisma.restaurant.count()).toBe(before);
  });

  it('createRestaurant creates the restaurant and an ACTIVE OWNER membership for the session user', async () => {
    as('own');
    const result = await createRestaurant(validCreate);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const membership = await t.prisma.membership.findUnique({
      where: { userId_restaurantId: { userId: 'own', restaurantId: result.restaurantId } },
    });
    expect(membership).toMatchObject({ role: 'OWNER', status: 'ACTIVE' });
    expect(membership?.hiredAt).toBeInstanceOf(Date);
    const restaurant = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: result.restaurantId } });
    expect(restaurant).toMatchObject({ isListed: false, tipPolicy: 'POOLED', townCode: 'PONCE' });
  });

  it('createRestaurant ignores client-supplied userId/ownerId and uses the session user', async () => {
    as('own');
    const result = await createRestaurant({ ...validCreate, name: 'Spoofed', userId: 'stf', ownerId: 'stf' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(await t.prisma.membership.count({ where: { restaurantId: result.restaurantId, userId: 'stf' } })).toBe(0);
    expect(await t.prisma.membership.count({ where: { restaurantId: result.restaurantId, userId: 'own' } })).toBe(1);
  });

  it('slug is lowercase ascii, accents stripped, with a 4-char lowercase alphanumeric suffix', async () => {
    as('own');
    const result = await createRestaurant({ name: 'Café Ñandú  #1!', townCode: 'PONCE' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.slug).toMatch(/^cafe-nandu-1-[a-z0-9]{4}$/);
  });

  it('tipNote longer than 280 characters is rejected with a field error', async () => {
    as('own');
    const result = await createRestaurant({ ...validCreate, tipNote: 'x'.repeat(281) });
    expect(result).toMatchObject({ ok: false, fieldErrors: { tipNote: expect.any(Array) } });
  });

  it('non-owners cannot update a restaurant', async () => {
    as('stf');
    await expect(updateRestaurant('r1', { name: 'Hacked' })).resolves.toMatchObject({ ok: false });
    as('out');
    await expect(updateRestaurant('r1', { name: 'Hacked' })).resolves.toMatchObject({ ok: false });
    as(null);
    await expect(updateRestaurant('r1', { name: 'Hacked' })).resolves.toMatchObject({ ok: false });
    expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r1' } })).name).toBe('R1');
  });

  it('owner updates fields, increments version, and empty tipNote becomes null', async () => {
    as('own');
    const before = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r1' } });
    const result = await updateRestaurant('r1', { tipPolicy: 'NONE', tipNote: '', isListed: true });
    expect(result.ok).toBe(true);
    const after = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r1' } });
    expect(after).toMatchObject({ tipPolicy: 'NONE', tipNote: null, isListed: true, slug: 'r1' });
    expect(after.version).toBe(before.version + 1);
  });

  it('non-owners cannot create or revoke invites', async () => {
    as('stf');
    await expect(createInvite('r1', { role: 'STAFF' })).resolves.toMatchObject({ ok: false });
    as('out');
    await expect(createInvite('r1', { role: 'STAFF' })).resolves.toMatchObject({ ok: false });
    as('own');
    const created = await createInvite('r1', { role: 'STAFF' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    as('stf');
    await expect(revokeInvite('r1', created.inviteId)).resolves.toMatchObject({ ok: false });
    as('out');
    await expect(revokeInvite('r1', created.inviteId)).resolves.toMatchObject({ ok: false });
  });

  it('invite stores only a 64-hex hash, the returned token matches it, and expiry is about 7 days out', async () => {
    as('own');
    const result = await createInvite('r1', {});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const token = result.url.replace('/join/', '');
    expect(token).toHaveLength(43);
    const row = await t.prisma.invite.findUniqueOrThrow({ where: { id: result.inviteId } });
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.tokenHash).not.toBe(token);
    expect(row.tokenHash).not.toContain(token);
    expect(row).toMatchObject({ role: 'STAFF', status: 'OPEN', createdByUserId: 'own', restaurantId: 'r1' });
    const days = (row.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
  });

  it('OWNER role invites are rejected', async () => {
    as('own');
    const result = await createInvite('r1', { role: 'OWNER' });
    expect(result).toMatchObject({ ok: false, fieldErrors: { role: expect.any(Array) } });
  });

  it('revoking another restaurant invite fails; own open invite is revoked once', async () => {
    as('own');
    const other = await createInvite('r2', { role: 'MANAGER' });
    expect(other.ok).toBe(true);
    if (!other.ok) return;
    await expect(revokeInvite('r1', other.inviteId)).resolves.toMatchObject({ ok: false });
    expect((await t.prisma.invite.findUniqueOrThrow({ where: { id: other.inviteId } })).status).toBe('OPEN');

    const own = await createInvite('r1', { role: 'MANAGER' });
    expect(own.ok).toBe(true);
    if (!own.ok) return;
    await expect(revokeInvite('r1', own.inviteId)).resolves.toMatchObject({ ok: true });
    expect((await t.prisma.invite.findUniqueOrThrow({ where: { id: own.inviteId } })).status).toBe('REVOKED');
    await expect(revokeInvite('r1', own.inviteId)).resolves.toMatchObject({ ok: false });
  });
});
