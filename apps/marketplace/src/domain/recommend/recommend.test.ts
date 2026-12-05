// Recommendations (T606) on real Postgres with FakeOccupancy standing in for Calendar.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CalendarUnavailableError, FakeOccupancy, type BusyPair, type OccupancyChecker } from '../../lib/calendar-http';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { TEST_IMAGES } from '../../test/images';
import { recommendForGap, recommendForMe, refreshRecommendations, type RecommendActor, type RecommendDeps } from './recommend';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const OWNER = '00000000-0000-4000-8000-0000000000d1';
const W1 = '00000000-0000-4000-8000-0000000000e1'; // top rated, available
const W2 = '00000000-0000-4000-8000-0000000000e2'; // no rating, available
const W3 = '00000000-0000-4000-8000-0000000000e3'; // not discoverable
const W4 = '00000000-0000-4000-8000-0000000000e4'; // COOK, not SERVER
const W5 = '00000000-0000-4000-8000-0000000000e5'; // blocked by R
const W6 = '00000000-0000-4000-8000-0000000000e6'; // no availability row for R (only R2)
const W7 = '00000000-0000-4000-8000-0000000000e7'; // Calendar says busy
const W8 = '00000000-0000-4000-8000-0000000000e8'; // already has an offer on the posting
const W10 = '00000000-0000-4000-8000-0000000000ea'; // no availability rows at all (unless a test adds an own row)
const W9 = '00000000-0000-4000-8000-0000000000e9'; // availability ends before the gap

const NOW = new Date('2027-03-01T12:00:00.000Z');
const START = '2027-03-05T22:00:00.000Z';
const END = '2027-03-06T03:00:00.000Z';
const WIN = [{ startAt: '2027-03-05T18:00:00.000Z', endAt: '2027-03-06T06:00:00.000Z' }];
const SHORT_WIN = [{ startAt: '2027-03-05T18:00:00.000Z', endAt: '2027-03-05T23:00:00.000Z' }];

const owner: RecommendActor = { userId: OWNER, tenantId: R, scopes: ['postings:write', 'search:read'] };
const free: OccupancyChecker = new FakeOccupancy();
const down: OccupancyChecker = { freeMany: () => Promise.reject(new CalendarUnavailableError()) };

run('recommendations (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let postingId: string;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  const deps = (occupancy: OccupancyChecker = free): RecommendDeps => ({ prisma: t.prisma, occupancy, now: () => NOW, images: TEST_IMAGES });

  const addPosting = async (over: Partial<{ restaurantId: string; positionCode: 'SERVER' | 'COOK'; startAt: string; endAt: string; status: 'OPEN' | 'CANCELLED' }> = {}) => {
    const p = await t.prisma.posting.create({
      data: {
        restaurantId: over.restaurantId ?? R,
        shiftId: randomUUID(),
        positionCode: over.positionCode ?? 'SERVER',
        startAt: new Date(over.startAt ?? START),
        endAt: new Date(over.endAt ?? END),
        hourlyRateCents: 1800,
        tipPolicy: 'POOLED',
        status: over.status ?? 'OPEN',
      },
    });
    return p.id;
  };

  const addWorker = async (
    userId: string,
    over: Partial<{ positions: ('SERVER' | 'COOK')[]; discoverable: boolean; ratingAvg: number | null; ratingCount: number; townCodes: string[] }> = {},
  ) =>
    t.prisma.workerProfile.create({
      data: {
        userId,
        firstName: `W${userId.slice(-2)}`,
        lastInitial: 'R',
        positions: over.positions ?? ['SERVER'],
        townCodes: over.townCodes ?? ['SAN_JUAN'],
        preferredDays: [],
        preferredBands: [],
        discoverable: over.discoverable ?? true,
        ratingAvg: over.ratingAvg === undefined ? null : over.ratingAvg,
        ratingCount: over.ratingCount ?? 0,
      },
    });

  const share = (userId: string, restaurantId: string, windows: unknown) =>
    t.prisma.workerAvailability.create({ data: { userId, restaurantId, windows: windows as object[], version: 1 } });
  /** The worker's own windows (T1400), shared with nobody. */
  const ownAvailability = (userId: string, windows: unknown) =>
    t.prisma.workerOwnAvailability.create({ data: { userId, windows: windows as object[], version: 1 } });

  beforeEach(async () => {
    await t.query(
      'DELETE FROM recommendation; DELETE FROM match; DELETE FROM offer; DELETE FROM posting; DELETE FROM restaurant_public; DELETE FROM worker_profile; DELETE FROM block; DELETE FROM worker_availability; DELETE FROM worker_own_availability',
    );
    await t.prisma.restaurantPublic.create({
      data: { restaurantId: R, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', tipPolicy: 'POOLED', isListed: true, version: 1, ratingAvg: 4.6, ratingCount: 10 },
    });
    await t.prisma.restaurantPublic.create({
      data: { restaurantId: R2, name: 'Oculto', slug: 'oculto', townCode: 'SAN_JUAN', tipPolicy: 'POOLED', isListed: false, version: 1 },
    });
    await addWorker(W1, { ratingAvg: 4.8, ratingCount: 10 });
    await addWorker(W2);
    await addWorker(W3, { discoverable: false });
    await addWorker(W4, { positions: ['COOK'] });
    await addWorker(W5);
    await addWorker(W6);
    await addWorker(W7);
    await addWorker(W8);
    await addWorker(W9);
    await addWorker(OWNER);
    for (const id of [W1, W2, W3, W4, W7, W8, OWNER]) await share(id, R, WIN);
    await share(W5, R, WIN);
    await t.prisma.block.create({ data: { userId: W5, restaurantId: R, blockedBy: 'RESTAURANT' } });
    await share(W6, R2, WIN);
    await share(W9, R, SHORT_WIN);
    postingId = await addPosting();
    await t.prisma.offer.create({
      data: {
        postingId,
        kind: 'APPLICATION',
        restaurantId: R,
        workerUserId: W8,
        status: 'APPLIED',
        hourlyRateCents: 1800,
        tipPolicy: 'POOLED',
        expiresAt: new Date('2027-03-04T00:00:00.000Z'),
      },
    });
  });

  describe('recommendForGap (FILL_GAPS)', () => {
    it('returns only discoverable, right-position, unblocked, available, Calendar-free workers, sorted with reasons', async () => {
      const out = await recommendForGap(deps(new FakeOccupancy([{ userId: W7, startAt: new Date(START), endAt: new Date(END) }])), owner, postingId);
      expect(out.map((c) => c.userId)).toEqual([W1, W2]);
      expect(out[0]!.score).toBeGreaterThanOrEqual(out[1]!.score);
      for (const c of out) {
        expect(c.reasons).toContain('matching.reason.available');
        expect(c.availability?.windows.length).toBeGreaterThan(0);
      }
      expect(out[0]!.reasons).toContain('matching.reason.top_rated');
      // Public card only: first name and last initial, no contact data.
      expect(Object.keys(out[0]!)).toEqual(expect.not.arrayContaining(['phone', 'email', 'surname']));
    });

    it('never recommends the acting owner', async () => {
      const out = await recommendForGap(deps(), owner, postingId);
      expect(out.map((c) => c.userId)).not.toContain(OWNER);
    });

    it('answers UNAVAILABLE when Calendar fails, never claiming anyone is free', async () => {
      await expect(recommendForGap(deps(down), owner, postingId)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    });

    it('wrong tenant or no postings:write → NOT_FOUND', async () => {
      const other: RecommendActor = { ...owner, tenantId: R2 };
      const noScope: RecommendActor = { ...owner, scopes: ['search:read'] };
      await expect(recommendForGap(deps(), other, postingId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(recommendForGap(deps(), noScope, postingId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(recommendForGap(deps(), owner, randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('a posting that is not open or has started → CONFLICT', async () => {
      const cancelled = await addPosting({ status: 'CANCELLED' });
      const past = await addPosting({ startAt: '2027-02-28T22:00:00.000Z', endAt: '2027-03-01T03:00:00.000Z' });
      await expect(recommendForGap(deps(), owner, cancelled)).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(recommendForGap(deps(), owner, past)).rejects.toMatchObject({ code: 'CONFLICT' });
    });

    it('ignores the worker’s own (unshared) availability: only rows shared with the restaurant count (T1400)', async () => {
      // W10 has own windows covering the gap but shared nothing; W6 shared only with R2 and has own windows too.
      await addWorker(W10);
      await ownAvailability(W10, WIN);
      await ownAvailability(W6, WIN);
      const out = await recommendForGap(deps(), owner, postingId);
      expect(out.map((c) => c.userId)).toEqual([W1, W2, W7]);
    });

    it('a Calendar-busy worker is excluded', async () => {
      const busy: BusyPair[] = [{ userId: W1, startAt: new Date(START), endAt: new Date(END) }];
      const out = await recommendForGap(deps(new FakeOccupancy(busy)), owner, postingId);
      expect(out.map((c) => c.userId)).toEqual([W2, W7]);
    });
  });

  describe('recommendForMe (PREFERENCES)', () => {
    it('lists open, future, listed postings; other positions are kept and flagged after the ones that fit (T1306)', async () => {
      const listed = await addPosting();
      const unlisted = await addPosting({ restaurantId: R2 });
      const cook = await addPosting({ positionCode: 'COOK' });
      const past = await addPosting({ startAt: '2027-02-28T22:00:00.000Z', endAt: '2027-03-01T03:00:00.000Z' });
      const offered = await addPosting();
      await t.prisma.offer.create({
        data: { postingId: offered, kind: 'OFFER', restaurantId: R, workerUserId: W2, status: 'OFFERED', hourlyRateCents: 1800, tipPolicy: 'POOLED', expiresAt: new Date('2027-03-04T00:00:00.000Z') },
      });
      const out = await recommendForMe(deps(), { userId: W2, tenantId: undefined, scopes: ['profile:read'] });
      const ids = out.map((p) => p.id);
      expect(ids.slice(0, 2).sort()).toEqual([postingId, listed].sort());
      expect(ids[2]).toBe(cook);
      expect(ids).not.toEqual(expect.arrayContaining([unlisted]));
      expect(ids).not.toContain(past);
      expect(ids).not.toContain(offered);
      expect(out.map((p) => p.mismatches)).toEqual([[], [], ['matching.mismatch.position']]);
      for (const p of out) {
        expect(p.reasons).toContain('matching.reason.available');
        expect(typeof p.score).toBe('number');
      }
    });

    it('flags each preference the posting misses, ranks by fewest mismatches, and carries no personal data (T1306)', async () => {
      // W1: Ponce only, minimum $20/h, max 4 h shifts, 4 h a week. Availability covers only the main posting.
      await t.prisma.workerProfile.update({
        where: { userId: W1 },
        data: { townCodes: ['PONCE'], minHourlyCents: 2000, maxShiftMinutes: 240, maxHoursPerWeek: 4 },
      });
      const other = await addPosting({ startAt: '2027-03-07T15:00:00.000Z', endAt: '2027-03-07T18:00:00.000Z' }); // 3 h, Sunday, outside WIN
      const out = await recommendForMe(deps(), { userId: W1, tenantId: undefined, scopes: ['profile:read'] });
      const byId = new Map(out.map((p) => [p.id, p]));
      // Main posting (5 h, $18): town, rate, shift length, hours cap. The 3 h one: town, rate, schedule.
      expect(byId.get(postingId)!.mismatches).toEqual([
        'matching.mismatch.town',
        'matching.mismatch.rate',
        'matching.mismatch.shift_length',
        'matching.mismatch.hours_cap',
      ]);
      expect(byId.get(other)!.mismatches).toEqual(['matching.mismatch.town', 'matching.mismatch.rate', 'matching.mismatch.schedule']);
      expect(out.map((p) => p.id)).toEqual([other, postingId]);
      const json = JSON.stringify(out);
      expect(json).not.toMatch(/phone|email|\+1787/i);
      expect(json).not.toContain(W1);
    });

    it('works with no availability rows (the gap itself counts as available)', async () => {
      await addWorker(W10);
      const out = await recommendForMe(deps(), { userId: W10, tenantId: undefined, scopes: ['profile:read'] });
      expect(out.map((p) => p.id)).toEqual([postingId]);
    });

    describe('own availability (T1400)', () => {
      // Fri–Sun 4 PM–midnight Puerto Rico (UTC-4), shared with nobody: Fri Mar 5, Sat Mar 6, Sun Mar 7.
      const EVENINGS = [
        { startAt: '2027-03-05T20:00:00.000Z', endAt: '2027-03-06T04:00:00.000Z' },
        { startAt: '2027-03-06T20:00:00.000Z', endAt: '2027-03-07T04:00:00.000Z' },
        { startAt: '2027-03-07T20:00:00.000Z', endAt: '2027-03-08T04:00:00.000Z' },
      ];
      const me: RecommendActor = { userId: W10, tenantId: undefined, scopes: ['profile:read'] };

      it('a worker with no team: a gig outside their own windows gets `schedule`, one inside does not', async () => {
        await addWorker(W10);
        await ownAvailability(W10, EVENINGS);
        const morning = await addPosting({ startAt: '2027-03-06T15:00:00.000Z', endAt: '2027-03-06T19:00:00.000Z' }); // Sat 11 AM–3 PM
        const out = await recommendForMe(deps(), me);
        const byId = new Map(out.map((p) => [p.id, p]));
        expect(byId.get(postingId)!.mismatches).toEqual([]); // Fri 6–11 PM
        expect(byId.get(morning)!.mismatches).toEqual(['matching.mismatch.schedule']);
        expect(out.map((p) => p.id)).toEqual([postingId, morning]);
      });

      it('the own row counts instead of the shared rows', async () => {
        // W1 shared WIN (covers the main posting) but their own windows now end before it.
        await ownAvailability(W1, SHORT_WIN);
        const out = await recommendForMe(deps(), { userId: W1, tenantId: undefined, scopes: ['profile:read'] });
        expect(out.find((p) => p.id === postingId)!.mismatches).toEqual(['matching.mismatch.schedule']);
      });

      it('an own row with no windows means no availability: nothing is flagged', async () => {
        await addWorker(W10);
        await ownAvailability(W10, []);
        const morning = await addPosting({ startAt: '2027-03-06T15:00:00.000Z', endAt: '2027-03-06T19:00:00.000Z' });
        const out = await recommendForMe(deps(), me);
        expect(out.map((p) => p.id).sort()).toEqual([postingId, morning].sort());
        expect(out.map((p) => p.mismatches)).toEqual([[], []]);
      });
    });

    it('a worker blocked by the restaurant sees none of its postings', async () => {
      const out = await recommendForMe(deps(), { userId: W5, tenantId: undefined, scopes: ['profile:read'] });
      expect(out).toEqual([]);
    });

    it('Calendar busy hides the posting; Calendar failure → UNAVAILABLE', async () => {
      const busy = new FakeOccupancy([{ userId: W1, startAt: new Date(START), endAt: new Date(END) }]);
      expect(await recommendForMe(deps(busy), { userId: W1, tenantId: undefined, scopes: ['profile:read'] })).toEqual([]);
      await expect(recommendForMe(deps(down), { userId: W1, tenantId: undefined, scopes: ['profile:read'] })).rejects.toMatchObject({
        code: 'UNAVAILABLE',
      });
    });

    it('no worker profile → NOT_FOUND', async () => {
      await expect(recommendForMe(deps(), { userId: randomUUID(), tenantId: undefined, scopes: ['profile:read'] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('refreshRecommendations (nightly FILL_GAPS cache)', () => {
    const rowsFor = async (posting: string) =>
      (await t.prisma.recommendation.findMany({ where: { mode: 'FILL_GAPS', subjectId: posting }, orderBy: { candidateId: 'asc' } })).map(
        (r) => r.candidateId,
      );

    it('fills the cache and replaces the rows for a posting', async () => {
      const first = await refreshRecommendations(deps());
      // The nightly job has no actor, so the owner (a discoverable SERVER with availability) is ranked too.
      expect(first).toEqual({ postings: 1, rows: 4, skipped: 0 });
      expect(await rowsFor(postingId)).toEqual([OWNER, W1, W2, W7].sort());

      await t.prisma.block.create({ data: { userId: W1, restaurantId: R, blockedBy: 'WORKER' } });
      const second = await refreshRecommendations(deps());
      expect(second).toEqual({ postings: 1, rows: 3, skipped: 0 });
      expect(await rowsFor(postingId)).toEqual([OWNER, W2, W7].sort());
      const row = await t.prisma.recommendation.findFirstOrThrow({ where: { subjectId: postingId, candidateId: W2 } });
      expect(row.reasons).toContain('matching.reason.available');
    });

    it('keeps the old rows when Calendar fails for that posting', async () => {
      await refreshRecommendations(deps());
      const before = await rowsFor(postingId);
      const result = await refreshRecommendations(deps(down));
      expect(result).toEqual({ postings: 0, rows: 0, skipped: 1 });
      expect(await rowsFor(postingId)).toEqual(before);
    });
  });

  // T1703: a shared cuisine is a soft plus. It names the cuisine on the reader's side and never hides anyone.
  describe('cuisine (T1703)', () => {
    const CUISINE_PREFIX = 'matching.reason.cuisine_';

    it('FILL_GAPS: a shared cuisine adds the owner line and keeps every candidate', async () => {
      await t.prisma.restaurantPublic.update({ where: { restaurantId: R }, data: { cuisineTypes: ['CRIOLLA'] } });
      await t.prisma.workerProfile.update({ where: { userId: W2 }, data: { cuisineTypes: ['CRIOLLA'] } });
      const out = await recommendForGap(
        deps(new FakeOccupancy([{ userId: W7, startAt: new Date(START), endAt: new Date(END) }])),
        owner,
        postingId,
      );
      // Same set as without cuisine (W7 is busy in Calendar): the bump only orders.
      expect(out.map((c) => c.userId)).toEqual([W1, W2]);
      expect(out.find((c) => c.userId === W2)!.reasons).toContain('matching.reason.cuisine_restaurant.CRIOLLA');
      expect(out.find((c) => c.userId === W2)!.reasons.some((r) => r.startsWith('matching.reason.cuisine_worker.'))).toBe(false);
      expect(out.find((c) => c.userId === W1)!.reasons.filter((r) => r.startsWith(CUISINE_PREFIX))).toEqual([]);
    });

    it('PREFERENCES: a shared cuisine adds the worker line on the postings for the worker, and hides nothing', async () => {
      await t.prisma.restaurantPublic.update({ where: { restaurantId: R }, data: { cuisineTypes: ['CRIOLLA', 'BAR'] } });
      await t.prisma.workerProfile.update({ where: { userId: W2 }, data: { cuisineTypes: ['BAR', 'CRIOLLA'] } });
      const worker: RecommendActor = { userId: W2, tenantId: undefined, scopes: [] };
      const out = await recommendForMe(deps(), worker);
      const item = out.find((p) => p.id === postingId);
      expect(item).toBeDefined();
      // The first of the worker's own cuisines that the restaurant lists (BAR), in the worker's words.
      expect(item!.reasons).toContain('matching.reason.cuisine_worker.BAR');
      expect(item!.reasons.some((r) => r.startsWith('matching.reason.cuisine_restaurant.'))).toBe(false);
      expect(item!.mismatches).toEqual([]);
    });

    it('no cuisine on either side changes nothing: no cuisine reason, same postings', async () => {
      const before = (await recommendForMe(deps(), { userId: W2, tenantId: undefined, scopes: [] })).map((p) => [p.id, p.score, p.reasons]);
      await t.prisma.workerProfile.update({ where: { userId: W2 }, data: { cuisineTypes: ['MARISCOS'] } });
      const after = (await recommendForMe(deps(), { userId: W2, tenantId: undefined, scopes: [] })).map((p) => [p.id, p.score, p.reasons]);
      expect(after).toEqual(before);
      expect(after.flatMap(([, , reasons]) => reasons as string[]).some((r) => r.startsWith(CUISINE_PREFIX))).toBe(false);
    });
  });
});
