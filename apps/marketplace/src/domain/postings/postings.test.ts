// T607 on real Postgres with a fake Workforce: rate floor (E30), tip policy snapshot and override (E31), retries
// reuse the same shift and posting, tenant isolation, patch/cancel rules, expiry, and the public board (E29):
// only open future postings of listed restaurants, never an address, staff or contact.
import { randomUUID } from 'node:crypto';
import { PostingDto } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ShiftDto } from '@mesero/contracts';
import type { GigShiftInput, WorkforceGateway } from '../../lib/workforce-http';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError } from '../../server/errors';
import { cancelPosting, createPosting, createPostingFromShift, expirePostings, getGig, listGigs, listPostings, patchPosting, type PostingDeps } from './postings';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const OWNER = '00000000-0000-4000-8000-0000000000d1';
const NOW = new Date('2027-03-01T12:00:00.000Z');
const START = '2027-03-05T22:00:00.000Z';
const END = '2027-03-06T03:00:00.000Z';
const owner = { userId: OWNER, tenantId: R };

class FakeWorkforce implements WorkforceGateway {
  shifts = new Map<string, { shiftId: string; input: GigShiftInput; cancelled: boolean }>();
  failNext: MarketplaceError | null = null;
  calls: string[] = [];
  createGigShift(input: GigShiftInput, key: string) {
    this.calls.push(`create:${key}`);
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      return Promise.reject(e);
    }
    const existing = this.shifts.get(key);
    if (existing) return Promise.resolve({ shiftId: existing.shiftId });
    const shiftId = randomUUID();
    this.shifts.set(key, { shiftId, input, cancelled: false });
    return Promise.resolve({ shiftId });
  }
  bookShift() {
    return Promise.resolve({ ok: true as const });
  }
  cancelShift(shiftId: string) {
    this.calls.push(`cancel:${shiftId}`);
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      return Promise.reject(e);
    }
    for (const s of this.shifts.values()) if (s.shiftId === shiftId) s.cancelled = true;
    return Promise.resolve();
  }
  /** Open schedule shifts of this restaurant that "Publicar como gig" may convert (T1505), by id. */
  schedule = new Map<string, ShiftDto>();
  postShiftAsGig(shiftId: string, input: { hourlyRateCents: number; note?: string }) {
    this.calls.push(`post:${shiftId}`);
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      return Promise.reject(e);
    }
    const s = this.schedule.get(shiftId);
    // Workforce answers another restaurant's (or a missing) shift with 404.
    if (!s) return Promise.reject(new MarketplaceError('NOT_FOUND'));
    if (s.staffId) return Promise.reject(new MarketplaceError('CONFLICT'));
    const next: ShiftDto = { ...s, source: 'GIG', hourlyRateCents: input.hourlyRateCents, version: s.version + 1 };
    this.schedule.set(shiftId, next);
    return Promise.resolve(next);
  }
  unpostGigShift(shiftId: string) {
    this.calls.push(`unpost:${shiftId}`);
    const s = this.schedule.get(shiftId);
    if (s) this.schedule.set(shiftId, { ...s, source: 'SCHEDULE', hourlyRateCents: null, version: s.version + 1 });
    return Promise.resolve();
  }
}

const openShift = (id: string, over: Partial<ShiftDto> = {}): ShiftDto => ({
  id,
  restaurantId: R,
  staffId: null,
  userId: null,
  staffName: null,
  positionId: randomUUID(),
  positionCode: 'BUSSER',
  startAt: START,
  endAt: END,
  status: 'PUBLISHED',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
  ...over,
});

const body = (over: Record<string, unknown> = {}) => ({
  restaurantId: R,
  positionCode: 'SERVER',
  startAt: START,
  endAt: END,
  hourlyRateCents: 1500,
  ...over,
});

run('postings (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let wf: FakeWorkforce;
  let deps: PostingDeps;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM match; DELETE FROM offer; DELETE FROM posting; DELETE FROM restaurant_public; DELETE FROM outbox_event');
    await t.query(
      `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, tip_note, is_listed, version, updated_at) VALUES
       ($1, 'La Placita', 'la-placita', 'SAN_JUAN', 'POOLED', 'Pozo entre meseros', true, 1, now()),
       ($2, 'Escondido', 'escondido', 'PONCE', 'NONE', null, false, 1, now())`,
      [R, R2],
    );
    wf = new FakeWorkforce();
    deps = { prisma: t.prisma, workforce: () => wf, minHourlyRateCents: 1000, now: () => NOW };
  });

  const create = (over: Record<string, unknown> = {}, key: string = randomUUID(), actor = owner) =>
    createPosting(deps, actor, body(over), key);

  describe('restaurant description (T1705)', () => {
    it('the posting carries the public restaurant description, null until the restaurant writes one', async () => {
      expect((await create()).body.restaurant.description).toBeNull();
      await t.query(`UPDATE restaurant_public SET description = 'Cocina criolla desde 1990.' WHERE restaurant_id = $1`, [R]);
      const gigs = await listGigs(t.prisma, {}, NOW);
      expect(gigs.find((g) => g.restaurant.id === R)?.restaurant.description).toBe('Cocina criolla desde 1990.');
    });
  });

  describe('create', () => {
    it('a restaurant with an unsettled failed charge cannot post (402 PAYMENT_REQUIRED); others can', async () => {
      await t.query('INSERT INTO payment_hold (match_id, restaurant_id) VALUES ($1, $2)', [randomUUID(), R]);
      await expect(create()).rejects.toMatchObject({ code: 'PAYMENT_REQUIRED', status: 402 });
      expect(wf.calls).toHaveLength(0);
      await t.query('DELETE FROM payment_hold');
      expect((await create()).status).toBe(201);
    });

    it('creates the GIG shift, the posting and the created event; the restaurant tip policy is snapshotted', async () => {
      const r = await create({ note: 'Traje negro' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({
        restaurant: { id: R, name: 'La Placita', townCode: 'SAN_JUAN', tipPolicy: 'POOLED' },
        positionCode: 'SERVER',
        hourlyRateCents: 1500,
        estimatedPayCents: 7500,
        tipPolicy: 'POOLED',
        tipNote: 'Pozo entre meseros',
        note: 'Traje negro',
        status: 'OPEN',
      });
      const [shift] = [...wf.shifts.values()];
      expect(shift!.input).toMatchObject({ restaurantId: R, positionCode: 'SERVER', hourlyRateCents: 1500, note: 'Traje negro' });
      const events = (await t.query(`SELECT type, aggregate_id, tenant_id FROM outbox_event`)).rows;
      expect(events).toEqual([{ type: 'marketplace.posting.created', aggregate_id: r.body.id, tenant_id: R }]);
    });

    it('E31: an override wins and drops the restaurant note; later restaurant changes do not touch the posting', async () => {
      const r = await create({ tipPolicyOverride: 'INDIVIDUAL' });
      expect(r.body).toMatchObject({ tipPolicy: 'INDIVIDUAL', tipNote: null });
      await t.query(`UPDATE restaurant_public SET tip_policy = 'NONE', tip_note = null WHERE restaurant_id = $1`, [R]);
      const again = (await listPostings(t.prisma, owner, { restaurantId: R }))[0]!;
      expect(again).toMatchObject({ tipPolicy: 'INDIVIDUAL', restaurant: { tipPolicy: 'NONE' } });
    });

    it('E30: below MIN_HOURLY_RATE_CENTS → RATE_BELOW_MINIMUM and nothing is created', async () => {
      await expect(create({ hourlyRateCents: 999 })).rejects.toMatchObject({ code: 'RATE_BELOW_MINIMUM', status: 422 });
      expect(wf.calls).toEqual([]);
      expect((await t.query('SELECT count(*)::int AS n FROM posting')).rows[0]).toEqual({ n: 0 });
    });

    it('T1503: a posting starting after the 3-month horizon (Puerto Rico) → 422 BEYOND_HORIZON; the last day is allowed', async () => {
      // NOW is 2027-03-01 in Puerto Rico: the horizon day is 2027-06-01, so starts through 2027-06-01 23:59 PR are fine.
      await expect(
        create({ startAt: '2027-06-02T00:00:00-04:00', endAt: '2027-06-02T06:00:00-04:00' }),
      ).rejects.toMatchObject({ code: 'BEYOND_HORIZON', status: 422 });
      expect(wf.calls).toEqual([]);
      expect((await t.query('SELECT count(*)::int AS n FROM posting')).rows[0]).toEqual({ n: 0 });

      const last = await create({ startAt: '2027-06-01T22:00:00-04:00', endAt: '2027-06-02T02:00:00-04:00' });
      expect(last.status).toBe(201);
    });

    it('a retry with the same key reuses the shift and returns the same posting (replayed)', async () => {
      const key = randomUUID();
      const first = await create({}, key);
      const second = await create({}, key);
      expect(second).toMatchObject({ status: 200, replayed: true, body: { id: first.body.id } });
      expect(wf.shifts.size).toBe(1);
      expect((await t.query('SELECT count(*)::int AS n FROM outbox_event')).rows[0]).toEqual({ n: 1 });
    });

    it('the same key from two owners creates two shifts (keys are scoped per user)', async () => {
      const key = randomUUID();
      await create({}, key);
      await create({}, key, { userId: randomUUID(), tenantId: R });
      expect(wf.shifts.size).toBe(2);
    });

    it.each([
      ['no Idempotency-Key', {}, undefined, 'VALIDATION'],
      ['tenant missing', {}, 'k', 'FORBIDDEN_TENANT'],
      ['start in the past', { startAt: '2027-02-01T10:00:00.000Z', endAt: '2027-02-01T12:00:00.000Z' }, 'k', 'VALIDATION'],
      ['end before start', { endAt: '2027-03-05T21:00:00.000Z' }, 'k', 'VALIDATION'],
    ] as const)('refuses: %s', async (name, over, key, code) => {
      const actor = name === 'tenant missing' ? { userId: OWNER, tenantId: undefined } : owner;
      await expect(createPosting(deps, actor, body(over), key === 'k' ? randomUUID() : key)).rejects.toMatchObject({ code });
      expect(wf.calls).toEqual([]);
    });

    it('a restaurant not yet in the read model is UNPROCESSABLE', async () => {
      const other = '00000000-0000-4000-8000-0000000000a9';
      await expect(createPosting(deps, { userId: OWNER, tenantId: other }, body({ restaurantId: other }), randomUUID())).rejects.toMatchObject({
        code: 'UNPROCESSABLE',
      });
    });

    it('a Workforce outage creates nothing', async () => {
      wf.failNext = new MarketplaceError('UNAVAILABLE');
      await expect(create()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      expect((await t.query('SELECT count(*)::int AS n FROM posting')).rows[0]).toEqual({ n: 0 });
    });
  });

  describe('from an open schedule shift (T1505)', () => {
    const fromShift = (shiftId: string, over: Record<string, unknown> = {}, actor: { userId: string; tenantId: string | undefined } = owner) =>
      createPostingFromShift(deps, actor, { restaurantId: R, shiftId, hourlyRateCents: 1500, ...over });

    it('E43: posts that same shift (no new shift): position and times from it, from_schedule set, created event', async () => {
      const shiftId = randomUUID();
      wf.schedule.set(shiftId, openShift(shiftId));
      const r = await fromShift(shiftId, { note: 'Cubre una baja' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ positionCode: 'BUSSER', startAt: START, endAt: END, hourlyRateCents: 1500, status: 'OPEN', note: 'Cubre una baja' });
      expect(wf.calls).toEqual([`post:${shiftId}`]);
      expect(wf.shifts.size).toBe(0); // createGigShift never called
      expect((await t.query('SELECT shift_id, from_schedule FROM posting')).rows).toEqual([{ shift_id: shiftId, from_schedule: true }]);
      expect((await t.query('SELECT type FROM outbox_event')).rows).toEqual([{ type: 'marketplace.posting.created' }]);
      // Cubrir turnos (FILL_GAPS) and the gig board see it like any posting.
      expect((await listGigs(t.prisma, {}, NOW)).map((g) => g.id)).toContain(r.body.id);
    });

    it('a repeat returns the live posting (200) without calling Workforce again', async () => {
      const shiftId = randomUUID();
      wf.schedule.set(shiftId, openShift(shiftId));
      const first = await fromShift(shiftId);
      const again = await fromShift(shiftId);
      expect(again).toMatchObject({ status: 200, replayed: true, body: { id: first.body.id } });
      expect(wf.calls).toEqual([`post:${shiftId}`]);
    });

    it('cancelling puts the shift back on the schedule (unpost, not cancel); it can be posted again', async () => {
      const shiftId = randomUUID();
      wf.schedule.set(shiftId, openShift(shiftId));
      const p = (await fromShift(shiftId)).body;
      await cancelPosting(deps, owner, p.id);
      expect(wf.calls).toEqual([`post:${shiftId}`, `unpost:${shiftId}`]);
      expect(wf.schedule.get(shiftId)).toMatchObject({ source: 'SCHEDULE', hourlyRateCents: null });
      const again = await fromShift(shiftId, { hourlyRateCents: 1700 });
      expect(again.status).toBe(201);
      expect(again.body.id).not.toBe(p.id);
      expect((await t.query(`SELECT status FROM posting ORDER BY created_at`)).rows).toEqual([{ status: 'CANCELLED' }, { status: 'OPEN' }]);
    });

    it('a plain posting still cancels its own GIG shift', async () => {
      const p = (await create()).body;
      await cancelPosting(deps, owner, p.id);
      expect(wf.calls.some((c) => c.startsWith('cancel:'))).toBe(true);
      expect(wf.calls.some((c) => c.startsWith('unpost:'))).toBe(false);
    });

    it('tenant mismatch: another restaurant in the body is FORBIDDEN_TENANT; another restaurant\'s shift is NOT_FOUND', async () => {
      const shiftId = randomUUID();
      wf.schedule.set(shiftId, openShift(shiftId));
      await expect(fromShift(shiftId, { restaurantId: R2 })).rejects.toMatchObject({ code: 'FORBIDDEN_TENANT' });
      await expect(fromShift(shiftId, {}, { userId: OWNER, tenantId: undefined })).rejects.toMatchObject({ code: 'FORBIDDEN_TENANT' });
      await expect(fromShift(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect((await t.query('SELECT count(*)::int AS n FROM posting')).rows[0]).toEqual({ n: 0 });
    });

    it('rate floor (E30) and payment hold are checked before Workforce is called', async () => {
      const shiftId = randomUUID();
      wf.schedule.set(shiftId, openShift(shiftId));
      await expect(fromShift(shiftId, { hourlyRateCents: 999 })).rejects.toMatchObject({ code: 'RATE_BELOW_MINIMUM' });
      await t.query('INSERT INTO payment_hold (match_id, restaurant_id) VALUES ($1, $2)', [randomUUID(), R]);
      await expect(fromShift(shiftId)).rejects.toMatchObject({ code: 'PAYMENT_REQUIRED' });
      await t.query('DELETE FROM payment_hold');
      expect(wf.calls).toEqual([]);
    });

    it('a shift that has started or is past the horizon is refused and put back; nothing is stored', async () => {
      const started = randomUUID();
      wf.schedule.set(started, openShift(started, { startAt: '2027-02-28T22:00:00.000Z', endAt: '2027-03-01T03:00:00.000Z' }));
      await expect(fromShift(started)).rejects.toMatchObject({ code: 'UNPROCESSABLE' });
      const far = randomUUID();
      wf.schedule.set(far, openShift(far, { startAt: '2027-06-10T22:00:00.000Z', endAt: '2027-06-11T03:00:00.000Z' }));
      await expect(fromShift(far)).rejects.toMatchObject({ code: 'BEYOND_HORIZON' });
      expect(wf.schedule.get(started)?.source).toBe('SCHEDULE');
      expect(wf.schedule.get(far)?.source).toBe('SCHEDULE');
      expect((await t.query('SELECT count(*)::int AS n FROM posting')).rows[0]).toEqual({ n: 0 });
    });

    it('a staffed shift is refused by Workforce (CONFLICT)', async () => {
      const shiftId = randomUUID();
      wf.schedule.set(shiftId, openShift(shiftId, { staffId: randomUUID() }));
      await expect(fromShift(shiftId)).rejects.toMatchObject({ code: 'CONFLICT' });
    });
  });

  describe('patch and cancel', () => {
    it('patch changes rate and note with the version; a stale version is CONFLICT; times are refused', async () => {
      const p = (await create()).body;
      const patched = await patchPosting(deps, owner, p.id, { version: 1, hourlyRateCents: 1800, note: 'Nuevo' });
      expect(patched).toMatchObject({ hourlyRateCents: 1800, note: 'Nuevo', estimatedPayCents: 9000 });
      await expect(patchPosting(deps, owner, p.id, { version: 1, note: 'x' })).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(patchPosting(deps, owner, p.id, { version: 2, startAt: START, endAt: END })).rejects.toMatchObject({ code: 'UNPROCESSABLE' });
      await expect(patchPosting(deps, owner, p.id, { version: 2, hourlyRateCents: 500 })).rejects.toMatchObject({ code: 'RATE_BELOW_MINIMUM' });
    });

    it('cancel cancels the Workforce shift, expires pending offers and emits posting.cancelled; repeating is a no-op', async () => {
      const p = (await create()).body;
      const shiftId = (await t.query('SELECT shift_id FROM posting WHERE id = $1', [p.id])).rows[0].shift_id as string;
      await t.query(
        `INSERT INTO offer (id, posting_id, kind, restaurant_id, worker_user_id, status, hourly_rate_cents, tip_policy, expires_at)
         VALUES ($1, $2, 'APPLICATION', $3, $4, 'APPLIED', 1500, 'POOLED', now() + interval '1 day')`,
        [randomUUID(), p.id, R, randomUUID()],
      );
      expect((await cancelPosting(deps, owner, p.id)).status).toBe('CANCELLED');
      expect(wf.calls).toContain(`cancel:${shiftId}`);
      expect((await t.query('SELECT status FROM offer')).rows).toEqual([{ status: 'EXPIRED' }]);
      expect((await t.query(`SELECT count(*)::int AS n FROM outbox_event WHERE type = 'marketplace.posting.cancelled'`)).rows[0]).toEqual({ n: 1 });
      expect((await cancelPosting(deps, owner, p.id)).status).toBe('CANCELLED');
      expect(wf.calls.filter((c) => c.startsWith('cancel:'))).toHaveLength(1);
    });

    it('cancel is refused with a live match; a Workforce outage leaves the posting OPEN', async () => {
      const p = (await create()).body;
      const shiftId = (await t.query('SELECT shift_id FROM posting WHERE id = $1', [p.id])).rows[0].shift_id as string;
      wf.failNext = new MarketplaceError('UNAVAILABLE');
      await expect(cancelPosting(deps, owner, p.id)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      expect((await t.query('SELECT status FROM posting')).rows).toEqual([{ status: 'OPEN' }]);
      const offerId = randomUUID();
      await t.query(
        `INSERT INTO offer (id, posting_id, kind, restaurant_id, worker_user_id, status, hourly_rate_cents, tip_policy, expires_at)
         VALUES ($1, $2, 'OFFER', $3, $4, 'ACCEPTED_BY_WORKER', 1500, 'POOLED', now() + interval '1 day')`,
        [offerId, p.id, R, randomUUID()],
      );
      await t.query(
        `INSERT INTO match (id, offer_id, restaurant_id, worker_user_id, shift_id, status) VALUES ($1, $2, $3, $4, $5, 'RESERVING')`,
        [randomUUID(), offerId, R, randomUUID(), shiftId],
      );
      await expect(cancelPosting(deps, owner, p.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    });

    it("another restaurant's posting is NOT_FOUND for patch, cancel and list", async () => {
      const p = (await create()).body;
      const other = { userId: OWNER, tenantId: R2 };
      await expect(patchPosting(deps, other, p.id, { version: 1, note: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(cancelPosting(deps, other, p.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(listPostings(t.prisma, other, { restaurantId: R })).rejects.toMatchObject({ code: 'FORBIDDEN_TENANT' });
    });
  });

  it('expirePostings marks OPEN postings whose start has passed', async () => {
    const p = (await create()).body;
    expect(await expirePostings(t.prisma, new Date('2027-03-05T21:59:00.000Z'))).toBe(0);
    expect(await expirePostings(t.prisma, new Date(START))).toBe(1);
    expect((await t.query('SELECT status, version FROM posting WHERE id = $1', [p.id])).rows[0]).toEqual({ status: 'EXPIRED', version: 2 });
  });

  describe('public gig board (E29)', () => {
    it('lists open future postings of listed restaurants with rate, estimated pay and tip policy; never an address or contact', async () => {
      const listed = (await create()).body;
      // Unlisted restaurant's posting, a cancelled one and a past one are hidden.
      const hidden = (await createPosting(deps, { userId: OWNER, tenantId: R2 }, body({ restaurantId: R2 }), randomUUID())).body;
      const cancelled = (await create({ startAt: '2027-03-07T22:00:00.000Z', endAt: '2027-03-08T02:00:00.000Z' })).body;
      await cancelPosting(deps, owner, cancelled.id);
      const gigs = await listGigs(t.prisma, {}, NOW);
      expect(gigs.map((g) => g.id)).toEqual([listed.id]);
      expect(gigs[0]).toMatchObject({ hourlyRateCents: 1500, estimatedPayCents: 7500, tipPolicy: 'POOLED' });
      expect(await listGigs(t.prisma, {}, new Date(START))).toEqual([]);
      const json = JSON.stringify(gigs);
      expect(json).not.toMatch(/address|phone|email|staff|shiftId|"userId"/i);
      expect(PostingDto.array().parse(gigs)).toEqual(gigs);
      await expect(getGig(t.prisma, hidden.id, NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(getGig(t.prisma, listed.id, NOW)).resolves.toMatchObject({ id: listed.id });
    });

    it("carries the restaurant's cuisine types on board items and the gig detail (T1700)", async () => {
      await t.query(`UPDATE restaurant_public SET cuisine_types = ARRAY['CRIOLLA', 'MARISCOS', 'BAR'] WHERE restaurant_id = $1`, [R]);
      const created = (await create()).body;
      expect(created.restaurant.cuisineTypes).toEqual(['CRIOLLA', 'MARISCOS', 'BAR']);
      const [gig] = await listGigs(t.prisma, {}, NOW);
      expect(gig?.restaurant.cuisineTypes).toEqual(['CRIOLLA', 'MARISCOS', 'BAR']);
      expect((await getGig(t.prisma, created.id, NOW)).restaurant.cuisineTypes).toEqual(['CRIOLLA', 'MARISCOS', 'BAR']);
      // A restaurant without any (the default) shows an empty list.
      await t.query(`UPDATE restaurant_public SET cuisine_types = DEFAULT WHERE restaurant_id = $1`, [R]);
      expect((await getGig(t.prisma, created.id, NOW)).restaurant.cuisineTypes).toEqual([]);
    });

    it('T1703: cuisineType lists postings whose restaurant lists it; an unknown value is VALIDATION', async () => {
      await t.query(`UPDATE restaurant_public SET cuisine_types = ARRAY['CRIOLLA'] WHERE restaurant_id = $1`, [R]);
      const criolla = (await create()).body;
      const R3 = '00000000-0000-4000-8000-0000000000a3';
      await t.query(
        `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, is_listed, version, updated_at, cuisine_types)
         VALUES ($1, 'Mariscos', 'mariscos', 'SAN_JUAN', 'POOLED', true, 1, now(), ARRAY['MARISCOS']::text[])`,
        [R3],
      );
      await t.prisma.posting.create({
        data: {
          restaurantId: R3,
          shiftId: randomUUID(),
          positionCode: 'SERVER',
          startAt: new Date('2027-03-07T22:00:00.000Z'),
          endAt: new Date('2027-03-08T02:00:00.000Z'),
          hourlyRateCents: 1500,
          tipPolicy: 'POOLED',
          status: 'OPEN',
        },
      });
      expect((await listGigs(t.prisma, { cuisineType: 'CRIOLLA' }, NOW)).map((g) => g.id)).toEqual([criolla.id]);
      expect((await listGigs(t.prisma, { cuisineType: 'MARISCOS' }, NOW)).map((g) => g.restaurant.id)).toEqual([R3]);
      expect(await listGigs(t.prisma, { cuisineType: 'BAR' }, NOW)).toEqual([]);
      // Unfiltered: nothing is hidden by the cuisine rule.
      expect(await listGigs(t.prisma, {}, NOW)).toHaveLength(2);
      await expect(listGigs(t.prisma, { cuisineType: 'PIZZA' }, NOW)).rejects.toMatchObject({ code: 'VALIDATION' });
    });

    it('filters by town, position, minimum rate and time window', async () => {
      const a = (await create()).body;
      const b = (await create({ positionCode: 'COOK', hourlyRateCents: 2000, startAt: '2027-03-10T12:00:00.000Z', endAt: '2027-03-10T18:00:00.000Z' })).body;
      expect((await listGigs(t.prisma, { townCode: 'SAN_JUAN' }, NOW)).map((g) => g.id).sort()).toEqual([a.id, b.id].sort());
      expect(await listGigs(t.prisma, { townCode: 'PONCE' }, NOW)).toEqual([]);
      expect((await listGigs(t.prisma, { positionCode: 'COOK' }, NOW)).map((g) => g.id)).toEqual([b.id]);
      expect((await listGigs(t.prisma, { minRateCents: '1800' }, NOW)).map((g) => g.id)).toEqual([b.id]);
      expect((await listGigs(t.prisma, { from: '2027-03-09T00:00:00.000Z', to: '2027-03-11T00:00:00.000Z' }, NOW)).map((g) => g.id)).toEqual([b.id]);
      await expect(listGigs(t.prisma, { townCode: 'NOWHERE' }, NOW)).rejects.toMatchObject({ code: 'VALIDATION' });
    });
  });
});
