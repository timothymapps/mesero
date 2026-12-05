import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { DEFAULT_IMAGE_URL_HOSTS, imageUrlPolicy } from '@mesero/contracts';
import { getPublicRestaurantBySlug as getBySlug } from './restaurants';

const IMAGES = imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'test');
const getPublicRestaurantBySlug = (prisma: Parameters<typeof getBySlug>[0], slug: string) => getBySlug(prisma, slug, IMAGES);

const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('getPublicRestaurantBySlug (real Postgres)', () => {
  let t: CoreTestDb;

  beforeAll(async () => {
    t = await createCoreTestDb();
    await t.prisma.restaurant.create({
      data: {
        id: 'r-unlisted',
        name: 'Oculto',
        slug: 'oculto-1',
        townCode: 'SAN_JUAN',
        addressLine: 'Calle Secreta 1',
        isListed: false,
      },
    });
    await t.prisma.restaurant.create({
      data: {
        id: 'r-listed',
        name: 'Público',
        slug: 'publico-1',
        townCode: 'SAN_JUAN',
        addressLine: 'Calle Secreta 2',
        description: 'Comida criolla',
        tipPolicy: 'POOLED',
        tipNote: 'Se reparte cada viernes',
        // An unknown code (none are written today) is dropped on read.
        cuisineTypes: ['CRIOLLA', 'NO_EXISTE', 'MARISCOS'],
        isListed: true,
      },
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('returns null for an unlisted restaurant', async () => {
    expect(await getPublicRestaurantBySlug(t.prisma, 'oculto-1')).toBeNull();
  });

  it('returns null for an unknown slug', async () => {
    expect(await getPublicRestaurantBySlug(t.prisma, 'no-existe')).toBeNull();
  });

  it('returns null for an invalid slug without querying', async () => {
    expect(await getPublicRestaurantBySlug(t.prisma, 'Bad Slug!')).toBeNull();
    expect(await getPublicRestaurantBySlug(t.prisma, 'a')).toBeNull();
  });

  it('returns only the public fields for a listed restaurant', async () => {
    const r = await getPublicRestaurantBySlug(t.prisma, 'publico-1');
    expect(r).toEqual({
      id: 'r-listed',
      name: 'Público',
      slug: 'publico-1',
      townCode: 'SAN_JUAN',
      description: 'Comida criolla',
      logoUrl: null,
      placePhotoUrls: [],
      menuUrl: null,
      tipPolicy: 'POOLED',
      tipNote: 'Se reparte cada viernes',
      cuisineTypes: ['CRIOLLA', 'MARISCOS'],
    });
    expect(r).not.toHaveProperty('addressLine');
    expect(JSON.stringify(r)).not.toContain('Calle Secreta');
  });

  it('returns an allowed logo and hides one that fails the image URL rule (T1100)', async () => {
    const allowed = 'https://lh3.googleusercontent.com/logo=s128';
    await t.prisma.restaurant.update({ where: { id: 'r-listed' }, data: { logoUrl: allowed } });
    expect((await getPublicRestaurantBySlug(t.prisma, 'publico-1'))?.logoUrl).toBe(allowed);
    for (const logoUrl of ['https://tracker.example.com/pixel.gif', 'javascript:alert(1)', 'http://localhost:3000/logo.png']) {
      await t.prisma.restaurant.update({ where: { id: 'r-listed' }, data: { logoUrl } });
      expect((await getPublicRestaurantBySlug(t.prisma, 'publico-1'))?.logoUrl).toBeNull();
    }
    await t.prisma.restaurant.update({ where: { id: 'r-listed' }, data: { logoUrl: null } });
  });

  it('returns the photos of the place and the menu under the same rule (T1701)', async () => {
    const allowed = 'https://lh3.googleusercontent.com/place=s1024';
    const menu = 'https://lh3.googleusercontent.com/menu=s1600';
    await t.prisma.restaurant.update({
      where: { id: 'r-listed' },
      data: { placePhotoUrls: ['https://tracker.example.com/pixel.gif', allowed], menuUrl: menu },
    });
    expect(await getPublicRestaurantBySlug(t.prisma, 'publico-1')).toMatchObject({ placePhotoUrls: [allowed], menuUrl: menu });
    await t.prisma.restaurant.update({ where: { id: 'r-listed' }, data: { menuUrl: 'javascript:alert(1)' } });
    expect((await getPublicRestaurantBySlug(t.prisma, 'publico-1'))?.menuUrl).toBeNull();
    await t.prisma.restaurant.update({ where: { id: 'r-listed' }, data: { placePhotoUrls: [], menuUrl: null } });
  });
});
