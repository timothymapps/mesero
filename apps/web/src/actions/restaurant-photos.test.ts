// "Fotos y menú" (T1701) against real Postgres: owner-only uploads of up to 2 photos of the place and 1 menu photo,
// limits enforced on the server, replaced and removed uploads retired while the ones in use are kept, and
// `core.restaurant.updated` carrying the change. Fake Blob store, no network.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../test/core-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
  blob: undefined as unknown,
}));
vi.mock('server-only', () => ({}));
vi.mock(import('lib/db'), async (importOriginal) => ({
  ...(await importOriginal()),
  db: () => state.prisma,
}));
vi.mock('lib/session', () => ({ getSession: async () => state.session }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('lib/images', async () => {
  const { imageUrlPolicy } = await import('@mesero/contracts');
  return { imagePolicy: () => imageUrlPolicy(['lh3.googleusercontent.com', 'app.mesero.test'], 'test') };
});
vi.mock('../server/uploads', async () => {
  const { prismaImageRepo } = await import('../server/uploads/repo');
  return {
    uploadDeps: () => ({ repo: prismaImageRepo(state.prisma), blob: state.blob, origin: 'https://app.mesero.test', now: () => new Date() }),
  };
});

const { removeRestaurantImage, uploadRestaurantImage } = await import('./restaurant-photos');
const { updateRestaurant } = await import('./restaurants');
const { memoryBlobStore } = await import('../server/uploads/blob');
const { fileOf, pngBytes } = await import('../server/uploads/test-images');
const { esPR } = await import('@mesero/ui/i18n');

const run = CORE_TEST_DB_URL ? describe : describe.skip;
const R = 'r-photos';
const E = esPR.owner.photos.errors;
const idOf = (url: string) => url.split('/').pop();

run('restaurant photos and menu (T1701)', () => {
  let t: CoreTestDb;
  let blob: ReturnType<typeof memoryBlobStore>;

  const as = (id: string | null) => {
    state.session = id ? { id, name: id, phoneVerified: true, isPlatformAdmin: false } : null;
  };
  const photoForm = async () => {
    const form = new FormData();
    form.set('photo', fileOf(await pngBytes()));
    return form;
  };
  const stored = () => t.prisma.restaurant.findUniqueOrThrow({ where: { id: R }, select: { placePhotoUrls: true, menuUrl: true, version: true } });
  const live = (kind: 'PLACE' | 'MENU') => t.prisma.storedImage.findMany({ where: { subjectId: R, kind, deletedAt: null } });
  const lastEvent = async () =>
    (await t.prisma.outboxEvent.findFirst({ where: { type: 'core.restaurant.updated', aggregateId: R }, orderBy: { seq: 'desc' } }))?.payload as
      | Record<string, unknown>
      | undefined;

  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
    for (const id of ['own', 'mgr', 'out']) await t.prisma.user.create({ data: { id, name: id, email: `${id}@t.invalid` } });
    await t.prisma.restaurant.create({ data: { id: R, name: 'Fotos', slug: 'fotos', townCode: 'PONCE', addressLine: 'Calle Privada 9' } });
    await t.prisma.restaurant.create({ data: { id: 'r-other', name: 'Otro', slug: 'otro', townCode: 'PONCE' } });
    await t.prisma.membership.createMany({
      data: [
        { userId: 'own', restaurantId: R, role: 'OWNER', status: 'ACTIVE' },
        { userId: 'mgr', restaurantId: R, role: 'MANAGER', status: 'ACTIVE' },
        { userId: 'own', restaurantId: 'r-other', role: 'OWNER', status: 'ACTIVE' },
      ],
    });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(() => {
    blob = memoryBlobStore();
    state.blob = blob;
  });

  it('only the OWNER may upload or remove: manager, outsider and signed-out are refused and nothing is stored', async () => {
    for (const who of ['mgr', 'out', null]) {
      as(who);
      await expect(uploadRestaurantImage(R, 'PLACE', await photoForm())).resolves.toMatchObject({ ok: false });
      await expect(uploadRestaurantImage(R, 'MENU', await photoForm())).resolves.toMatchObject({ ok: false });
      await expect(removeRestaurantImage(R, 'PLACE', 'https://app.mesero.test/api/images/places/x')).resolves.toMatchObject({ ok: false });
    }
    expect(blob.files.size).toBe(0);
    expect(await t.prisma.storedImage.count({ where: { subjectId: R } })).toBe(0);
  });

  it('refuses an unknown kind and a bad file, in Spanish', async () => {
    as('own');
    await expect(uploadRestaurantImage(R, 'LOGO', await photoForm())).resolves.toMatchObject({ ok: false });
    await expect(uploadRestaurantImage(R, 'GALLERY', await photoForm())).resolves.toMatchObject({ ok: false });
    const form = new FormData();
    form.set('photo', fileOf(new TextEncoder().encode('<svg/>'), 'a.png', 'image/png'));
    await expect(uploadRestaurantImage(R, 'PLACE', form)).resolves.toEqual({ ok: false, error: E.BAD_TYPE });
    state.blob = null;
    await expect(uploadRestaurantImage(R, 'PLACE', await photoForm())).resolves.toEqual({ ok: false, error: E.UPLOADS_DISABLED });
  });

  it('place photos: 2 are stored in order with the version bump and the event; a 3rd is refused and removed again', async () => {
    as('own');
    const before = await stored();
    const first = await uploadRestaurantImage(R, 'PLACE', await photoForm());
    const second = await uploadRestaurantImage(R, 'PLACE', await photoForm());
    expect(first).toMatchObject({ ok: true, placePhotoUrls: [expect.stringMatching(/^https:\/\/app\.mesero\.test\/api\/images\/places\/[0-9a-f-]{36}$/)] });
    if (!second.ok) throw new Error('second upload failed');
    expect(second.placePhotoUrls).toHaveLength(2);
    const after = await stored();
    expect(after.placePhotoUrls).toEqual(second.placePhotoUrls);
    expect(after.version).toBe(before.version + 2);
    expect(await lastEvent()).toMatchObject({ placePhotoUrls: second.placePhotoUrls, menuUrl: null });
    expect(blob.files.size).toBe(2);

    const third = await uploadRestaurantImage(R, 'PLACE', await photoForm());
    expect(third).toEqual({ ok: false, error: E.LIMIT_REACHED });
    expect((await stored()).placePhotoUrls).toEqual(second.placePhotoUrls);
    expect(blob.files.size).toBe(2);
    expect((await live('PLACE')).map((r) => r.id).sort()).toEqual(second.placePhotoUrls.map(idOf).sort());
  });

  it('replacing a place photo keeps its position, retires only the replaced upload and keeps the other one', async () => {
    as('own');
    const [a, b] = (await stored()).placePhotoUrls;
    if (!a || !b) throw new Error('expected two place photos');
    const replaced = await uploadRestaurantImage(R, 'PLACE', await photoForm(), a);
    if (!replaced.ok) throw new Error('replace failed');
    expect(replaced.placePhotoUrls[1]).toBe(b);
    expect(replaced.placePhotoUrls[0]).not.toBe(a);
    expect(blob.deleted).toEqual([`places/${idOf(a)}.webp`]);
    expect((await live('PLACE')).map((r) => r.id).sort()).toEqual(replaced.placePhotoUrls.map(idOf).sort());
    // Replacing an image that is not there is refused (and the new upload removed again).
    await expect(uploadRestaurantImage(R, 'PLACE', await photoForm(), a)).resolves.toEqual({ ok: false, error: E.NOT_FOUND });
  });

  it('removing a place photo retires it and keeps the other', async () => {
    as('own');
    const [a, b] = (await stored()).placePhotoUrls;
    if (!a || !b) throw new Error('expected two place photos');
    await expect(removeRestaurantImage(R, 'PLACE', a)).resolves.toMatchObject({ ok: true, placePhotoUrls: [b] });
    expect(blob.deleted).toEqual([`places/${idOf(a)}.webp`]);
    expect((await live('PLACE')).map((r) => r.id)).toEqual([idOf(b)]);
    await expect(removeRestaurantImage(R, 'PLACE', a)).resolves.toEqual({ ok: false, error: E.NOT_FOUND });
  });

  it('menu: one photo; a 2nd is refused, replacing it retires the old one, removing clears it', async () => {
    as('own');
    const first = await uploadRestaurantImage(R, 'MENU', await photoForm());
    if (!first.ok || !first.menuUrl) throw new Error('menu upload failed');
    expect(first.menuUrl).toMatch(/\/api\/images\/menus\/[0-9a-f-]{36}$/);
    expect(await lastEvent()).toMatchObject({ menuUrl: first.menuUrl });

    await expect(uploadRestaurantImage(R, 'MENU', await photoForm())).resolves.toEqual({ ok: false, error: E.LIMIT_REACHED });
    expect((await stored()).menuUrl).toBe(first.menuUrl);

    const replaced = await uploadRestaurantImage(R, 'MENU', await photoForm(), first.menuUrl);
    if (!replaced.ok || !replaced.menuUrl) throw new Error('menu replace failed');
    expect(blob.deleted).toContain(`menus/${idOf(first.menuUrl)}.webp`);
    expect((await live('MENU')).map((r) => r.id)).toEqual([idOf(replaced.menuUrl)]);
    // The photos of the place are untouched by menu changes.
    expect(replaced.placePhotoUrls).toHaveLength(1);

    await expect(removeRestaurantImage(R, 'MENU', replaced.menuUrl)).resolves.toMatchObject({ ok: true, menuUrl: null });
    expect(await live('MENU')).toEqual([]);
  });

  it('no address line in the event; the event payload passes the contract', async () => {
    const payload = await lastEvent();
    expect(JSON.stringify(payload)).not.toContain('Calle Privada');
    expect(payload).not.toHaveProperty('addressLine');
  });

  it("updateRestaurant: place and menu URLs must pass the host rule and may not point at another restaurant's upload", async () => {
    as('own');
    const mine = (await stored()).placePhotoUrls;
    await expect(updateRestaurant('r-other', { placePhotoUrls: mine })).resolves.toMatchObject({ ok: false, fieldErrors: { placePhotoUrls: expect.any(Array) } });
    await expect(updateRestaurant(R, { menuUrl: 'https://evil.example.com/menu.png' })).resolves.toMatchObject({ ok: false, fieldErrors: { menuUrl: expect.any(Array) } });
    await expect(updateRestaurant(R, { placePhotoUrls: ['https://lh3.googleusercontent.com/a', 'https://lh3.googleusercontent.com/b', 'https://lh3.googleusercontent.com/c'] })).resolves.toMatchObject({ ok: false });
    // Clearing the list through updateRestaurant retires the uploads that dropped out.
    await expect(updateRestaurant(R, { placePhotoUrls: [] })).resolves.toMatchObject({ ok: true });
    expect(await live('PLACE')).toEqual([]);
  });
});
