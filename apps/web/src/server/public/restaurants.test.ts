import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { getPublicRestaurantBySlug } from './restaurants';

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
      tipPolicy: 'POOLED',
      tipNote: 'Se reparte cada viernes',
    });
    expect(r).not.toHaveProperty('addressLine');
    expect(JSON.stringify(r)).not.toContain('Calle Secreta');
  });
});
