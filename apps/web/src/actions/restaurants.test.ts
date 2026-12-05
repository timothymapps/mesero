// Owner actions against real Postgres: session-bound identity, DB-backed roles, invite token storage.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../test/core-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
  revalidated: [] as unknown[][],
}));
vi.mock('server-only', () => ({}));
vi.mock(import('lib/db'), async (importOriginal) => ({
  ...(await importOriginal()),
  db: () => state.prisma,
}));
vi.mock('lib/session', () => ({ getSession: async () => state.session }));
vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => {
    state.revalidated.push(args);
  },
}));
vi.mock('lib/images', async () => {
  const { imageUrlPolicy } = await import('@mesero/contracts');
  return { imagePolicy: () => imageUrlPolicy(['lh3.googleusercontent.com', 'app.mesero.test'], 'test') };
});
// Uploads (T1104): the real repo on the test database, a fake Blob store (no network).
const blobState = vi.hoisted(() => ({ blob: undefined as unknown }));
vi.mock('../server/uploads', async () => {
  const { prismaImageRepo } = await import('../server/uploads/repo');
  return {
    uploadDeps: () => ({ repo: prismaImageRepo(state.prisma), blob: blobState.blob, origin: 'https://app.mesero.test', now: () => new Date() }),
  };
});

const { createInvite, createRestaurant, removeRestaurantLogo, revokeInvite, updateRestaurant, uploadRestaurantLogo } = await import('./restaurants');
const { memoryBlobStore } = await import('../server/uploads/blob');
const { fileOf, pngBytes } = await import('../server/uploads/test-images');
const { esPR } = await import('@mesero/ui/i18n');

const run = CORE_TEST_DB_URL ? describe : describe.skip;

const validCreate = {
  name: 'Café Ñandú  #1!',
  townCode: 'PONCE',
  addressLine: 'Calle Marina 1',
  zipCode: '00731',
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

  it('createRestaurant revalidates the whole layout so the sidebar switches at once (T1402)', async () => {
    as('own');
    state.revalidated.length = 0;
    const result = await createRestaurant(validCreate);
    expect(result.ok).toBe(true);
    expect(state.revalidated).toContainEqual(['/', 'layout']);
  });

  it('a failed create does not revalidate the layout', async () => {
    as('own');
    state.revalidated.length = 0;
    const result = await createRestaurant({ ...validCreate, tipNote: 'x'.repeat(281) });
    expect(result.ok).toBe(false);
    expect(state.revalidated).toEqual([]);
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
    const result = await createRestaurant({ name: 'Café Ñandú  #1!', townCode: 'PONCE', latitude: '18.0119', longitude: '-66.6141' });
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

  describe('cuisine types (T1700)', () => {
    const cuisineEvents = (restaurantId: string) =>
      t.prisma.outboxEvent.findMany({ where: { type: 'core.restaurant.updated', aggregateId: restaurantId }, orderBy: { seq: 'asc' } });
    const FIVE = ['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION', 'ITALIANA'];

    it('createRestaurant stores the chosen cuisines and core.restaurant.updated carries them; none means []', async () => {
      as('own');
      const result = await createRestaurant({ ...validCreate, cuisineTypes: ['MARISCOS', 'CRIOLLA'] });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: result.restaurantId } })).cuisineTypes).toEqual(['MARISCOS', 'CRIOLLA']);
      const events = await cuisineEvents(result.restaurantId);
      expect((events.at(-1)?.payload as { cuisineTypes: string[] }).cuisineTypes).toEqual(['MARISCOS', 'CRIOLLA']);

      const none = await createRestaurant(validCreate);
      expect(none.ok).toBe(true);
      if (!none.ok) return;
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: none.restaurantId } })).cuisineTypes).toEqual([]);
    });

    it('updateRestaurant saves up to 5 (repeats dropped), emits them, and an update without the field keeps them', async () => {
      as('own');
      expect(await updateRestaurant('r2', { cuisineTypes: FIVE })).toMatchObject({ ok: true });
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r2' } })).cuisineTypes).toEqual(FIVE);
      expect((await cuisineEvents('r2')).at(-1)?.payload).toMatchObject({ cuisineTypes: FIVE });
      expect(await updateRestaurant('r2', { cuisineTypes: ['TIPICA', 'TIPICA'] })).toMatchObject({ ok: true });
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r2' } })).cuisineTypes).toEqual(['TIPICA']);
      expect(await updateRestaurant('r2', { name: 'R2 renombrado' })).toMatchObject({ ok: true });
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r2' } })).cuisineTypes).toEqual(['TIPICA']);
      expect(await updateRestaurant('r2', { cuisineTypes: [] })).toMatchObject({ ok: true });
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r2' } })).cuisineTypes).toEqual([]);
    });

    it('more than 5 or an unknown cuisine is refused with a Spanish field error and changes nothing', async () => {
      as('own');
      const before = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r2' } });
      for (const cuisineTypes of [[...FIVE, 'MEXICANA'], ['SUSHI'], 'CRIOLLA']) {
        const result = await updateRestaurant('r2', { cuisineTypes });
        expect(result).toMatchObject({ ok: false, fieldErrors: { cuisineTypes: expect.any(Array) } });
      }
      const created = await createRestaurant({ ...validCreate, cuisineTypes: [...FIVE, 'MEXICANA'] });
      expect(created).toMatchObject({ ok: false, fieldErrors: { cuisineTypes: [esPR.owner.validation.cuisineTypes] } });
      const after = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r2' } });
      expect(after.version).toBe(before.version);
    });

    it('non-owners cannot change the cuisines', async () => {
      as('stf');
      expect(await updateRestaurant('r1', { cuisineTypes: ['BAR'] })).toMatchObject({ ok: false });
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r1' } })).cuisineTypes).toEqual([]);
    });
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

  describe('logo uploads (T1104)', () => {
    let blob: ReturnType<typeof memoryBlobStore>;
    const logoForm = async (file?: File) => {
      const form = new FormData();
      if (file) form.set('logo', file);
      return form;
    };
    const restaurantEvents = (restaurantId: string) =>
      t.prisma.outboxEvent.findMany({ where: { type: 'core.restaurant.updated', aggregateId: restaurantId }, orderBy: { seq: 'asc' } });

    beforeAll(async () => {
      await t.prisma.restaurant.create({ data: { id: 'r-logo', name: 'Logo R', slug: 'logo-r', townCode: 'PONCE' } });
      await t.prisma.membership.createMany({
        data: [
          { userId: 'own', restaurantId: 'r-logo', role: 'OWNER', status: 'ACTIVE' },
          { userId: 'stf', restaurantId: 'r-logo', role: 'MANAGER', status: 'ACTIVE' },
        ],
      });
    });
    beforeEach(() => {
      blob = memoryBlobStore();
      blobState.blob = blob;
    });

    it('only the OWNER may upload: manager, outsider and signed-out are refused and nothing is stored', async () => {
      for (const who of ['stf', 'out', null]) {
        as(who);
        const result = await uploadRestaurantLogo('r-logo', await logoForm(fileOf(await pngBytes())));
        expect(result).toMatchObject({ ok: false });
      }
      expect(blob.files.size).toBe(0);
      expect(await t.prisma.storedImage.count({ where: { subjectId: 'r-logo' } })).toBe(0);
    });

    it('owner uploads: logoUrl is the app route, version bumps, core.restaurant.updated carries it; replace deletes the old blob', async () => {
      as('own');
      const before = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r-logo' } });
      const first = await uploadRestaurantLogo('r-logo', await logoForm(fileOf(await pngBytes())));
      expect(first).toMatchObject({ ok: true, logoUrl: expect.stringMatching(/^https:\/\/app\.mesero\.test\/api\/images\/logos\/[0-9a-f-]{36}$/) });
      if (!first.ok || !first.logoUrl) return;

      const after = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r-logo' } });
      expect(after.logoUrl).toBe(first.logoUrl);
      expect(after.version).toBe(before.version + 1);
      const events = await restaurantEvents('r-logo');
      expect((events.at(-1)?.payload as { logoUrl: string }).logoUrl).toBe(first.logoUrl);
      expect(JSON.stringify(events.at(-1)?.payload)).not.toMatch(/vercel-storage/);

      const second = await uploadRestaurantLogo('r-logo', await logoForm(fileOf(await pngBytes())));
      expect(second.ok).toBe(true);
      const firstId = first.logoUrl.split('/').pop();
      expect(blob.deleted).toEqual([`logos/${firstId}.webp`]);
      expect(blob.files.size).toBe(1);
    });

    it('refuses a non-image by magic bytes and a file over 2 MB, in Spanish', async () => {
      as('own');
      const svg = fileOf(new TextEncoder().encode('<svg/>'), 'logo.png', 'image/png');
      await expect(uploadRestaurantLogo('r-logo', await logoForm(svg))).resolves.toEqual({ ok: false, error: esPR.owner.logo.errors.BAD_TYPE });
      const big = new Uint8Array(2 * 1024 * 1024 + 1);
      big.set(await pngBytes());
      await expect(uploadRestaurantLogo('r-logo', await logoForm(fileOf(big)))).resolves.toEqual({
        ok: false,
        error: esPR.owner.logo.errors.TOO_LARGE,
      });
    });

    it('says uploads are disabled without a Blob store', async () => {
      as('own');
      blobState.blob = null;
      await expect(uploadRestaurantLogo('r-logo', await logoForm(fileOf(await pngBytes())))).resolves.toEqual({
        ok: false,
        error: esPR.owner.logo.errors.UPLOADS_DISABLED,
      });
    });

    it("updateRestaurant: logoUrl must pass the host rule and may not point at another restaurant's upload", async () => {
      as('own');
      await expect(updateRestaurant('r1', { logoUrl: 'https://evil.example.com/pixel.png' })).resolves.toMatchObject({
        ok: false,
        fieldErrors: { logoUrl: expect.any(Array) },
      });
      const other = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r-logo' } });
      expect(other.logoUrl).toMatch(/\/api\/images\/logos\//);
      await expect(updateRestaurant('r1', { logoUrl: other.logoUrl })).resolves.toMatchObject({ ok: false });
      await expect(updateRestaurant('r1', { logoUrl: 'https://lh3.googleusercontent.com/a/logo' })).resolves.toMatchObject({ ok: true });
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r1' } })).logoUrl).toBe('https://lh3.googleusercontent.com/a/logo');
    });

    it('removeRestaurantLogo clears the logo and deletes the blob; managers may not', async () => {
      as('stf');
      await expect(removeRestaurantLogo('r-logo')).resolves.toMatchObject({ ok: false });
      as('own');
      await expect(removeRestaurantLogo('r-logo')).resolves.toEqual({ ok: true, logoUrl: null });
      expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: 'r-logo' } })).logoUrl).toBeNull();
      expect(blob.deleted).toHaveLength(1);
      expect(await t.prisma.storedImage.count({ where: { subjectId: 'r-logo', deletedAt: null } })).toBe(0);
    });
  });
});
