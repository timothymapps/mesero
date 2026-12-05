// Worker search (T604): who may be found, filters, ranking, pagination and the DTO, on real Postgres when
// MARKETPLACE_TEST_DATABASE_URL is set. Spec: docs/marketplace-search.md.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SearchWorkersQuery } from '@mesero/contracts';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError, parseInput } from '../../server/errors';
import { TEST_IMAGES } from '../../test/images';
import { decodeCursor, encodeCursor, escapeLike, filterHash, normalizeFilters, searchWorkers } from './search';

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const ACTOR = 'actor-owner';
const NOW = new Date('2027-03-05T12:00:00.000Z');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

interface WorkerOpts {
  id?: string;
  first?: string;
  initial?: string;
  bio?: string | null;
  positions?: string[];
  towns?: string[];
  discoverable?: boolean;
  rating?: number | null;
  count?: number;
  phoneVerified?: boolean;
}

run('worker search (E18, E19, §2–§5)', () => {
  let t: MarketplaceTestDb;
  let n = 0;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM worker_availability');
    await t.query('DELETE FROM block');
    await t.query('DELETE FROM worker_profile');
  });

  const uid = (label: string) => `w-${label}-${++n}`;

  async function worker(label: string, o: WorkerOpts = {}): Promise<string> {
    const userId = o.id ?? uid(label);
    await t.query(
      `INSERT INTO worker_profile (user_id, first_name, last_initial, bio, positions, town_codes, discoverable,
                                   phone_verified, rating_avg, rating_count, updated_at)
       VALUES ($1, $2, $3, $4, $5::"PositionCode"[], $6::text[], $7, $8, $9, $10, now())`,
      [
        userId,
        o.first ?? 'Ana',
        o.initial ?? 'R',
        o.bio === undefined ? null : o.bio,
        o.positions ?? ['SERVER'],
        o.towns ?? ['SAN_JUAN'],
        o.discoverable ?? true,
        o.phoneVerified ?? false,
        o.rating === undefined ? null : o.rating,
        o.count ?? 0,
      ],
    );
    return userId;
  }

  const share = (userId: string, windows: { startAt: string; endAt: string }[], restaurantId = R) =>
    t.query(
      `INSERT INTO worker_availability (user_id, restaurant_id, windows, version, updated_at)
       VALUES ($1, $2, $3::jsonb, 1, now())`,
      [userId, restaurantId, JSON.stringify(windows)],
    );

  const block = (userId: string, blockedBy: 'WORKER' | 'RESTAURANT', restaurantId = R) =>
    t.query(`INSERT INTO block (user_id, restaurant_id, blocked_by) VALUES ($1, $2, $3)`, [userId, restaurantId, blockedBy]);

  const search = (query: Record<string, unknown> = {}, restaurantId = R) =>
    searchWorkers(t.prisma, { restaurantId, actorUserId: ACTOR, query: query as never, now: NOW, images: TEST_IMAGES });

  const idsOf = (r: { items: { userId: string }[] }) => r.items.map((i) => i.userId);

  it('E19: a worker blocked by the worker or by the restaurant is absent; a block for another restaurant is not', async () => {
    const byWorker = await worker('bw');
    const byRestaurant = await worker('br');
    const otherRestaurant = await worker('or');
    const visible = await worker('ok');
    await block(byWorker, 'WORKER');
    await block(byRestaurant, 'RESTAURANT');
    await block(otherRestaurant, 'WORKER', R2);
    const ids = idsOf(await search());
    expect(ids).not.toContain(byWorker);
    expect(ids).not.toContain(byRestaurant);
    expect(ids).toContain(otherRestaurant);
    expect(ids).toEqual([...new Set(ids)]);
    expect(ids).toContain(visible);
  });

  it('non-discoverable workers are absent, and the caller is never in their own results', async () => {
    const hidden = await worker('hidden', { discoverable: false });
    const shown = await worker('shown');
    await worker('caller', { id: ACTOR });
    const ids = idsOf(await search());
    expect(ids).not.toContain(hidden);
    expect(ids).toContain(shown);
    expect(ids).not.toContain(ACTOR);
  });

  it('cards carry the photo and the gallery (T1701), passed through the image rule', async () => {
    const id = await worker('gallery');
    const G1 = 'https://lh3.googleusercontent.com/a/g1';
    const G2 = 'https://lh3.googleusercontent.com/a/g2';
    await t.query(`UPDATE worker_profile SET photo_url = $2, gallery_urls = $3::text[] WHERE user_id = $1`, [
      id,
      G1,
      [G2, 'https://tracker.example.com/p.gif'],
    ]);
    const plain = await worker('nogallery');
    const items = (await search()).items;
    expect(items.find((i) => i.userId === id)).toMatchObject({ photoUrl: G1, galleryUrls: [G2] });
    expect(items.find((i) => i.userId === plain)?.galleryUrls).toEqual([]);
  });

  it('E18: a worker who did not share has no availability key; a shared one has its windows', async () => {
    const plain = await worker('plain');
    const shared = await worker('shared');
    await share(shared, [
      { startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' },
      { startAt: '2027-03-20T13:00:00.000Z', endAt: '2027-03-20T17:00:00.000Z' }, // beyond the 14-day horizon
    ]);
    const result = await search();
    const byId = new Map(result.items.map((i) => [i.userId, i]));
    expect('availability' in byId.get(plain)!).toBe(false);
    expect(byId.get(shared)!.availability).toEqual({
      windows: [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }],
    });
  });

  it('a window shared with another restaurant is not shown to this one', async () => {
    const w = await worker('elsewhere');
    await share(w, [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }], R2);
    const card = (await search()).items.find((i) => i.userId === w)!;
    expect('availability' in card).toBe(false);
  });

  it('from/to returns only workers who shared with an overlapping window', async () => {
    const overlapping = await worker('ov');
    const outside = await worker('out');
    const notShared = await worker('ns');
    await share(overlapping, [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }]);
    await share(outside, [{ startAt: '2027-03-06T13:00:00.000Z', endAt: '2027-03-06T17:00:00.000Z' }]);
    const r = await search({ from: '2027-03-05T14:00:00.000Z', to: '2027-03-05T15:00:00.000Z' });
    expect(idsOf(r)).toEqual([overlapping]);
    expect(idsOf(r)).not.toContain(notShared);
    expect(r.items[0]!.availability).toEqual({
      windows: [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }],
    });
  });

  it('positionCode, townCode and minRating filter; unrated workers are excluded by minRating', async () => {
    const cook = await worker('cook', { positions: ['COOK'], towns: ['PONCE'], rating: 4.5, count: 4 });
    const server = await worker('server', { positions: ['SERVER'], towns: ['SAN_JUAN'], rating: 2, count: 4 });
    const unrated = await worker('unrated', { positions: ['COOK'], towns: ['PONCE'] });
    expect(idsOf(await search({ positionCode: 'COOK' }))).toEqual(expect.arrayContaining([cook, unrated]));
    expect(idsOf(await search({ positionCode: 'COOK' }))).not.toContain(server);
    expect(idsOf(await search({ townCode: 'PONCE' }))).toEqual(expect.arrayContaining([cook, unrated]));
    expect(idsOf(await search({ townCode: 'PONCE' }))).not.toContain(server);
    expect(idsOf(await search({ minRating: 4 }))).toEqual([cook]);
  });

  it('a worker with no towns listed is not matched by a town filter', async () => {
    const noTown = await worker('notown', { towns: [] });
    expect(idsOf(await search({ townCode: 'SAN_JUAN' }))).not.toContain(noTown);
  });

  it('q matches first name and bio, and % and _ match literally', async () => {
    const promo = await worker('promo', { first: 'Luis', bio: 'Promo 50% off' });
    const other = await worker('other', { first: 'Marta', bio: 'Promo 5000 off' });
    const pct = idsOf(await search({ q: '0%' }));
    expect(pct).toEqual([promo]);
    expect(idsOf(await search({ q: '0_' }))).toEqual([]);
    expect(idsOf(await search({ q: 'marta' }))).toEqual([other]);
    expect(escapeLike('a%b_c\\d')).toBe('a\\%b\\_c\\\\d');
  });

  it('ordering: shared first, then rank (Bayesian), then user_id', async () => {
    const rated = await worker('rated', { rating: 5, count: 10 }); // rank 4.5
    const prior = await worker('prior'); // rank 3.5 (no ratings)
    const shared = await worker('sharedlow', { rating: 1, count: 10 }); // shared, so first regardless of rank
    await share(shared, [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }]);
    expect(idsOf(await search())).toEqual([shared, rated, prior]);
  });

  it('pagination over 45 workers returns 20 + 20 + 5 with no duplicates and a null cursor at the end', async () => {
    const all: string[] = [];
    for (let i = 0; i < 45; i++) all.push(await worker(`p${i}`, { rating: (i % 5) + 1, count: i % 7 }));
    const first = await search();
    const second = await search({ cursor: first.nextCursor! });
    const third = await search({ cursor: second.nextCursor! });
    expect(first.items).toHaveLength(20);
    expect(second.items).toHaveLength(20);
    expect(third.items).toHaveLength(5);
    expect(third.nextCursor).toBeNull();
    const seen = [...idsOf(first), ...idsOf(second), ...idsOf(third)];
    expect(new Set(seen).size).toBe(45);
    expect(seen.sort()).toEqual([...all].sort());
  });

  it('a cursor reused with different filters is VALIDATION; a garbage cursor is VALIDATION', async () => {
    for (let i = 0; i < 25; i++) await worker(`c${i}`);
    const first = await search();
    await expect(search({ cursor: first.nextCursor!, positionCode: 'COOK' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(search({ cursor: 'not-a-cursor' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(search({ cursor: Buffer.from('{"v":2}').toString('base64url') })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('from without to, to not after from, a span over 14 days and a one-character q are VALIDATION', async () => {
    await expect(search({ from: '2027-03-05T13:00:00.000Z' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(search({ to: '2027-03-05T13:00:00.000Z' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      search({ from: '2027-03-05T13:00:00.000Z', to: '2027-03-05T12:00:00.000Z' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      search({ from: '2027-03-01T00:00:00.000Z', to: '2027-03-16T00:00:01.000Z' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(search({ q: 'a' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('cards carry the worker cuisine types (T1700); a worker without any has []', async () => {
    const withCuisines = await worker('cuisine');
    await t.query(`UPDATE worker_profile SET cuisine_types = ARRAY['CRIOLLA', 'BAR', 'FUSION'] WHERE user_id = $1`, [withCuisines]);
    const without = await worker('nocuisine');
    const r = await search();
    expect(r.items.find((i) => i.userId === withCuisines)?.cuisineTypes).toEqual(['CRIOLLA', 'BAR', 'FUSION']);
    expect(r.items.find((i) => i.userId === without)?.cuisineTypes).toEqual([]);
  });

  it('T1703: cuisineType keeps the workers whose profile lists it; unset hides nobody; an unknown value is refused', async () => {
    const criolla = await worker('criolla');
    await t.query(`UPDATE worker_profile SET cuisine_types = ARRAY['MARISCOS', 'CRIOLLA'] WHERE user_id = $1`, [criolla]);
    const mariscos = await worker('mariscos');
    await t.query(`UPDATE worker_profile SET cuisine_types = ARRAY['MARISCOS'] WHERE user_id = $1`, [mariscos]);
    const plain = await worker('plain');
    expect(idsOf(await search({ cuisineType: 'CRIOLLA' })).sort()).toEqual([criolla].sort());
    expect(idsOf(await search({ cuisineType: 'MARISCOS' })).sort()).toEqual([criolla, mariscos].sort());
    expect(idsOf(await search({ cuisineType: 'BAR' }))).toEqual([]);
    expect(idsOf(await search({})).sort()).toEqual([criolla, mariscos, plain].sort());
    expect(idsOf(await search({ cuisineType: 'CRIOLLA', positionCode: 'HOST' }))).toEqual([]);
    expect(() => parseInput(SearchWorkersQuery, { restaurantId: R, cuisineType: 'PIZZA' })).toThrow(MarketplaceError);
  });

  it('the DTO never carries contact or private fields', async () => {
    await worker('dto', { bio: 'Sobre mí visible', phoneVerified: true });
    const shared = await worker('dto2');
    await share(shared, [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }]);
    const r = await search();
    expect(r.items.length).toBeGreaterThan(0);
    const keys = JSON.stringify(r.items.map((i) => Object.keys(i)));
    expect(keys).not.toMatch(/phone(?!Verified)|email|surname|lastName|minHourly|maxHours/i);
    expect(r.items.find((i) => i.phoneVerified)).toBeDefined();
    // The bio is shown on the card (T1705), as the worker wrote it.
    expect(r.items.find((i) => i.phoneVerified)?.bio).toBe('Sobre mí visible');
  });
});

describe('cursor and filter helpers', () => {
  const base = { positionCode: undefined, townCode: undefined, minRating: undefined, q: undefined, from: undefined, to: undefined };

  it('T1703: the cuisine filter is part of the cursor hash only when set', () => {
    const plain = filterHash(R, normalizeFilters(base));
    expect(filterHash(R, normalizeFilters({ ...base, cuisineType: 'CRIOLLA' }))).not.toBe(plain);
    expect(normalizeFilters({ ...base, cuisineType: 'CRIOLLA' }).cuisineType).toBe('CRIOLLA');
    expect(normalizeFilters(base).cuisineType).toBeNull();
  });

  it('normalises an empty q to not set and trims a valid one', () => {
    expect(normalizeFilters({ ...base, q: '   ' }).q).toBeNull();
    expect(normalizeFilters({ ...base, q: '  ana ' }).q).toBe('ana');
  });

  it('the filter hash depends on the restaurant and every filter, and is 16 hex chars', () => {
    const f = normalizeFilters({ ...base, positionCode: 'COOK' });
    expect(filterHash(R, f)).toMatch(/^[0-9a-f]{16}$/);
    expect(filterHash(R, f)).not.toBe(filterHash(R2, f));
    expect(filterHash(R, f)).not.toBe(filterHash(R, normalizeFilters({ ...base, positionCode: 'HOST' })));
  });

  it('round-trips a cursor and rejects one for another filter hash or version', () => {
    const hash = filterHash(R, normalizeFilters(base));
    const raw = encodeCursor({ s: 1, r: '4.5000', u: 'w-1' }, hash);
    expect(decodeCursor(raw, hash)).toEqual({ s: 1, r: '4.5000', u: 'w-1' });
    expect(() => decodeCursor(raw, 'ffffffffffffffff')).toThrow();
    const v2 = Buffer.from(JSON.stringify({ v: 2, s: 1, r: '4.5000', u: 'w-1', f: hash })).toString('base64url');
    expect(() => decodeCursor(v2, hash)).toThrow();
  });
});
