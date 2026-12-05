// Worker profile route (T602): auth, scopes, validation and the round-trip, on real Postgres when
// MARKETPLACE_TEST_DATABASE_URL is set.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/db')>()),
  db: () => state.prisma,
}));

const { GET, PUT } = await import('./route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const U1 = '00000000-0000-4000-8000-0000000000e1';
const U2 = '00000000-0000-4000-8000-0000000000e2';

const validBody = {
  firstName: 'Ana',
  lastInitial: 'R',
  bio: 'Mesera',
  positions: ['SERVER'],
  townCodes: ['SAN_JUAN'],
  preferredDays: [1, 3],
  preferredBands: ['DINNER'],
  maxHoursPerWeek: 30,
  minHourlyCents: 1250,
  minShiftMinutes: 240,
  maxShiftMinutes: 480,
  discoverable: true,
};

const ctxNone = noParams();

run('/api/v1/profile/me', () => {
  let t: MarketplaceTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createMarketplaceTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });

  const put = async (userId: string, body: unknown, scopes = ['profile:write']) =>
    PUT(apiRequest('PUT', '/profile/me', { headers: await authFor(keys, userId, scopes), body }), ctxNone);
  const get = async (userId: string, scopes = ['profile:read']) =>
    GET(apiRequest('GET', '/profile/me', { headers: await authFor(keys, userId, scopes) }), ctxNone);

  it('401 without a token', async () => {
    await expectProblem(await GET(apiRequest('GET', '/profile/me'), ctxNone), 401, 'UNAUTHENTICATED');
    await expectProblem(await PUT(apiRequest('PUT', '/profile/me', { body: validBody }), ctxNone), 401, 'UNAUTHENTICATED');
  });

  it('403 with the wrong scope', async () => {
    await expectProblem(await get(U1, ['profile:write']), 403, 'FORBIDDEN');
    await expectProblem(await put(U1, validBody, ['profile:read']), 403, 'FORBIDDEN');
  });

  it('GET is 404 before the first PUT', async () => {
    await expectProblem(await get(U1), 404, 'NOT_FOUND');
  });

  it('PUT then GET round-trips, with the acting user taken from the token', async () => {
    const res = await put(U1, validBody);
    expect(res.status).toBe(200);
    const saved = (await res.json()) as Record<string, unknown>;
    expect(saved).toMatchObject({ userId: U1, firstName: 'Ana', lastInitial: 'R', discoverable: true, phoneVerified: false });

    const read = await get(U1);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(saved);
  });

  it('400 VALIDATION with the bio field for a phone number in "Sobre mí" (T1705 review); nothing is saved', async () => {
    const res = await put(U1, { ...validBody, bio: 'Llámame al 787-555-0100' });
    const problem = await expectProblem(res, 400, 'VALIDATION');
    expect(problem.fields).toEqual({ bio: 'No incluyas números de teléfono en «Sobre mí». Los restaurantes te contactan por la app.' });
    expect(await put(U1, { ...validBody, bio: 'Cinco años, 2019-2023' })).toHaveProperty('status', 200);
  });

  it('400 VALIDATION for an unknown town code and for a two-letter last initial', async () => {
    await expectProblem(await put(U1, { ...validBody, townCodes: ['NOT_A_TOWN'] }), 400, 'VALIDATION');
    await expectProblem(await put(U1, { ...validBody, lastInitial: 'Ro' }), 400, 'VALIDATION');
  });

  it('cuisine types (T1700): PUT stores up to 5, GET returns them; a 6th, an unknown value or a repeat is 400', async () => {
    const five = ['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION', 'ITALIANA'];
    const res = await put(U1, { ...validBody, cuisineTypes: five });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { cuisineTypes: string[] }).cuisineTypes).toEqual(five);
    expect(((await (await get(U1)).json()) as { cuisineTypes: string[] }).cuisineTypes).toEqual(five);
    await expectProblem(await put(U1, { ...validBody, cuisineTypes: [...five, 'MEXICANA'] }), 400, 'VALIDATION');
    await expectProblem(await put(U1, { ...validBody, cuisineTypes: ['SUSHI'] }), 400, 'VALIDATION');
    await expectProblem(await put(U1, { ...validBody, cuisineTypes: ['BAR', 'BAR'] }), 400, 'VALIDATION');
    // Refused writes changed nothing.
    expect(((await (await get(U1)).json()) as { cuisineTypes: string[] }).cuisineTypes).toEqual(five);
  });

  it('two users never see each other\'s profile', async () => {
    await put(U1, validBody);
    await expectProblem(await get(U2), 404, 'NOT_FOUND');
    const other = await put(U2, { ...validBody, firstName: 'Luis', lastInitial: 'C' });
    expect(other.status).toBe(200);
    const mine = (await (await get(U1)).json()) as { firstName: string; userId: string };
    expect(mine).toMatchObject({ userId: U1, firstName: 'Ana' });
  });
});
