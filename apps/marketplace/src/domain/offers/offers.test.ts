// T609 on real Postgres with a fake Workforce: E15 (one side only → nothing), E16 (both → assigned, exactly one
// match.confirmed), E17 (two accepts at once → one CONFIRMED, one FAILED), both acceptance orders, double accept,
// worker busy elsewhere → FAILED, Workforce outage → RESERVING then retry, expiry, payouts gate, permissions.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalendarUnavailableError, FakeOccupancy, type BusyPair } from '../../lib/calendar-http';
import type { BookOutcome, GigShiftInput, WorkforceGateway } from '../../lib/workforce-http';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError } from '../../server/errors';
import { GOOGLE_PHOTO, TEST_IMAGES } from '../../test/images';
import {
  applyCheck,
  createApplication,
  completeMatch,
  createOffer,
  expireOffers,
  listMatches,
  listOffers,
  respondToOffer,
  retryReserving,
  type OfferActor,
  type OfferDeps,
} from './offers';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const OWNER = '00000000-0000-4000-8000-0000000000d1';
const W1 = '00000000-0000-4000-8000-0000000000e1';
const W2 = '00000000-0000-4000-8000-0000000000e2';
const NOW = new Date('2027-03-01T12:00:00.000Z');
const owner: OfferActor = { userId: OWNER, tenantId: R, scopes: ['postings:read', 'postings:write', 'offers:write', 'offers:read'] };
const worker = (userId: string): OfferActor => ({ userId, tenantId: undefined, scopes: ['offers:write', 'offers:read', 'matches:read'] });

class FakeWorkforce implements WorkforceGateway {
  booked = new Map<string, { userId: string; key: string }>();
  busy = new Set<string>();
  down = false;
  calls: { shiftId: string; userId: string; key: string; sub: string }[] = [];
  constructor(private readonly sub: string) {}
  createGigShift(_i: GigShiftInput, _k: string): Promise<{ shiftId: string }> {
    return Promise.reject(new Error('not used'));
  }
  cancelShift(): Promise<void> {
    return Promise.resolve();
  }
  postShiftAsGig(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  unpostGigShift(): Promise<void> {
    return Promise.resolve();
  }
  bookShift(shiftId: string, w: { userId: string; displayName: string }, key: string): Promise<BookOutcome> {
    this.calls.push({ shiftId, userId: w.userId, key, sub: this.sub });
    if (this.down) return Promise.reject(new MarketplaceError('UNAVAILABLE'));
    const prior = this.booked.get(shiftId);
    if (prior) return Promise.resolve(prior.key === key ? { ok: true } : { ok: false, reason: 'SHIFT_UNAVAILABLE' });
    if (this.busy.has(w.userId)) return Promise.resolve({ ok: false, reason: 'WORKER_BUSY' });
    this.booked.set(shiftId, { userId: w.userId, key });
    return Promise.resolve({ ok: true });
  }
}

run('offers and matches (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let shared: { booked: FakeWorkforce['booked']; busy: Set<string>; down: boolean; calls: FakeWorkforce['calls'] };
  let calendar: { busy: BusyPair[]; down: boolean };
  // T1501: a worker busy in the posting's window (20:00 → 01:00 overlaps 22:00 → 03:00).
  const overlapping = (userId: string): BusyPair => ({ userId, startAt: new Date('2027-03-05T20:00:00Z'), endAt: new Date('2027-03-06T01:00:00Z') });
  let deps: OfferDeps;
  let payoutsOk: boolean;
  let postingId: string;
  let shiftId: string;

  const events = async (type: string) =>
    ((await t.query(`SELECT count(*)::int AS n FROM outbox_event WHERE type = $1`, [type])).rows[0] as { n: number }).n;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query(
      'DELETE FROM match; DELETE FROM offer; DELETE FROM posting; DELETE FROM restaurant_public; DELETE FROM worker_profile; DELETE FROM block; DELETE FROM outbox_event',
    );
    await t.query(
      `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, is_listed, version, updated_at)
       VALUES ($1, 'La Placita', 'la-placita', 'SAN_JUAN', 'POOLED', true, 1, now())`,
      [R],
    );
    for (const [id, name] of [
      [W1, 'Ana'],
      [W2, 'Beto'],
    ] as const) {
      await t.query(
        `INSERT INTO worker_profile (user_id, first_name, last_initial, positions, town_codes, preferred_days, preferred_bands, discoverable, updated_at)
         VALUES ($1, $2, 'R', '{SERVER}', '{SAN_JUAN}', '{}', '{}', true, now())`,
        [id, name],
      );
    }
    postingId = randomUUID();
    shiftId = randomUUID();
    await t.query(
      `INSERT INTO posting (id, restaurant_id, shift_id, position_code, start_at, end_at, hourly_rate_cents, tip_policy)
       VALUES ($1, $2, $3, 'SERVER', '2027-03-05T22:00:00Z', '2027-03-06T03:00:00Z', 1500, 'POOLED')`,
      [postingId, R, shiftId],
    );
    shared = { booked: new Map(), busy: new Set(), down: false, calls: [] };
    calendar = { busy: [], down: false };
    payoutsOk = true;
    deps = {
      prisma: t.prisma,
      workforce: ({ userId }) => {
        const f = new FakeWorkforce(userId);
        f.booked = shared.booked;
        f.busy = shared.busy;
        f.calls = shared.calls;
        Object.defineProperty(f, 'down', { get: () => shared.down });
        return f;
      },
      payouts: { payoutsEnabled: () => Promise.resolve(payoutsOk) },
      occupancy: () => ({
        freeMany: (pairs) => (calendar.down ? Promise.reject(new CalendarUnavailableError()) : new FakeOccupancy(calendar.busy).freeMany(pairs)),
      }),
      offerTtlHours: 24,
      now: () => NOW,
      images: TEST_IMAGES,
    };
  });

  const offerTo = (w: string) => createOffer(deps, owner, { postingId, workerUserId: w });
  const applyAs = (w: string) => createApplication(deps, worker(w), { postingId });

  it('T1821: the offer event carries the job facts, and the worker list shows the job', async () => {
    const o = await offerTo(W1);
    const a = await applyAs(W2);
    const payloadOf = async (aggregateId: string) =>
      (await t.query(`SELECT payload FROM outbox_event WHERE type = 'marketplace.offer.created' AND aggregate_id = $1`, [aggregateId])).rows[0] as {
        payload: Record<string, unknown>;
      };
    const job = { restaurantName: 'La Placita', positionCode: 'SERVER', startAt: '2027-03-05T22:00:00.000Z', endAt: '2027-03-06T03:00:00.000Z' };
    expect((await payloadOf(o.id)).payload).toMatchObject(job);
    expect((await payloadOf(a.id)).payload).toMatchObject(job);
    const [mine] = await listOffers(t.prisma, worker(W1), { role: 'worker' }, TEST_IMAGES);
    expect(mine!.job).toEqual({ restaurantSlug: 'la-placita', ...job });
  });

  it('E15: one side only (offer sent, application made) → no booking, no match, no confirmation', async () => {
    const o = await offerTo(W1);
    const a = await applyAs(W2);
    expect(o).toMatchObject({ kind: 'OFFER', status: 'OFFERED', hourlyRateCents: 1500, tipPolicy: 'POOLED', expiresAt: '2027-03-02T12:00:00.000Z' });
    expect(a).toMatchObject({ kind: 'APPLICATION', status: 'APPLIED' });
    expect(shared.calls).toEqual([]);
    expect((await t.query('SELECT count(*)::int AS n FROM match')).rows[0]).toEqual({ n: 0 });
    expect(await events('marketplace.match.confirmed')).toBe(0);
    expect(await events('marketplace.offer.created')).toBe(2);
  });

  it('E16 (offer → worker accepts): booked with key = match id, CONFIRMED, posting FILLED, others EXPIRED, one match.confirmed', async () => {
    const o = await offerTo(W1);
    const other = await applyAs(W2);
    const res = await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
    expect(res.offer.status).toBe('ACCEPTED_BY_WORKER');
    expect(res.match).toMatchObject({ status: 'CONFIRMED', shiftId, workerUserId: W1, hourlyRateCents: 1500, postingId, positionCode: 'SERVER' });
    expect(shared.calls).toEqual([{ shiftId, userId: W1, key: res.match!.id, sub: W1 }]);
    expect((await t.query('SELECT status FROM posting')).rows).toEqual([{ status: 'FILLED' }]);
    expect((await t.query('SELECT status FROM offer WHERE id = $1', [other.id])).rows).toEqual([{ status: 'EXPIRED' }]);
    expect(await events('marketplace.match.confirmed')).toBe(1);
    expect(await events('marketplace.posting.filled')).toBe(1);
    const payload = (await t.query(`SELECT payload FROM outbox_event WHERE type = 'marketplace.match.confirmed'`)).rows[0].payload;
    expect(JSON.stringify(payload)).toContain('2027-03-06T03:00:00.000Z');
  });

  it('T1818: the applicant closed by the owner\'s choice reads filledElsewhere; a real expiry does not', async () => {
    const chosen = await applyAs(W1);
    const other = await applyAs(W2);
    await respondToOffer(deps, owner, chosen.id, { action: 'ACCEPT' });
    const forOwner = await listOffers(t.prisma, owner, { role: 'restaurant' }, TEST_IMAGES);
    expect(forOwner.find((x) => x.id === other.id)).toMatchObject({ status: 'EXPIRED', filledElsewhere: true });
    expect(forOwner.find((x) => x.id === chosen.id)?.filledElsewhere).toBeFalsy();
    const forWorker = await listOffers(t.prisma, worker(W2), { role: 'worker' }, TEST_IMAGES);
    expect(forWorker.find((x) => x.id === other.id)).toMatchObject({ status: 'EXPIRED', filledElsewhere: true });
  });

  it('E16 (application → owner accepts): ACCEPTED_BY_RESTAURANT and CONFIRMED', async () => {
    const a = await applyAs(W1);
    const res = await respondToOffer(deps, owner, a.id, { action: 'ACCEPT' });
    expect(res.offer.status).toBe('ACCEPTED_BY_RESTAURANT');
    expect(res.match?.status).toBe('CONFIRMED');
  });

  it('E17: two accepts on the same gap at once → one CONFIRMED, one FAILED, one booking', async () => {
    const a1 = await applyAs(W1);
    const a2 = await applyAs(W2);
    const results = await Promise.allSettled([
      respondToOffer(deps, owner, a1.id, { action: 'ACCEPT' }),
      respondToOffer(deps, owner, a2.id, { action: 'ACCEPT' }),
    ]);
    const statuses = (await t.query('SELECT status FROM match ORDER BY status')).rows.map((r: { status: string }) => r.status);
    // The second accept either finds the posting FILLED (CONFLICT, no match) or a live match (FAILED match).
    expect(statuses.filter((s: string) => s === 'CONFIRMED')).toHaveLength(1);
    expect(shared.booked.size).toBe(1);
    expect(await events('marketplace.match.confirmed')).toBe(1);
    const rejected = results.filter((r) => r.status === 'rejected');
    for (const r of rejected) expect((r as PromiseRejectedResult).reason).toMatchObject({ code: 'CONFLICT' });
    expect(rejected.length + statuses.filter((s: string) => s === 'FAILED').length).toBe(1);
  });

  it('E17 on a posted schedule shift (T1505, from_schedule): two accepts at once → one CONFIRMED, one booking', async () => {
    await t.query('UPDATE posting SET from_schedule = true WHERE id = $1', [postingId]);
    const a1 = await applyAs(W1);
    const a2 = await applyAs(W2);
    await Promise.allSettled([
      respondToOffer(deps, owner, a1.id, { action: 'ACCEPT' }),
      respondToOffer(deps, owner, a2.id, { action: 'ACCEPT' }),
    ]);
    const statuses = (await t.query('SELECT status FROM match')).rows.map((r: { status: string }) => r.status);
    expect(statuses.filter((s: string) => s === 'CONFIRMED')).toHaveLength(1);
    expect(shared.booked.size).toBe(1);
    expect([...shared.booked.keys()]).toEqual([shiftId]);
    expect((await t.query('SELECT status FROM posting')).rows).toEqual([{ status: 'FILLED' }]);
  });

  it('double accept of the same offer: the second is CONFLICT and nothing is booked twice', async () => {
    const o = await offerTo(W1);
    await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
    await expect(respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(shared.calls).toHaveLength(1);
  });

  it('worker booked elsewhere → FAILED (WORKER_BUSY), match.failed, posting stays OPEN, no confirmation', async () => {
    shared.busy.add(W1);
    const o = await offerTo(W1);
    const res = await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
    expect(res.match?.status).toBe('FAILED');
    expect((await t.query('SELECT failure_reason FROM match')).rows).toEqual([{ failure_reason: 'WORKER_BUSY' }]);
    expect(await events('marketplace.match.failed')).toBe(1);
    expect(await events('marketplace.match.confirmed')).toBe(0);
    expect((await t.query('SELECT status FROM posting')).rows).toEqual([{ status: 'OPEN' }]);
    // The posting can still be filled by someone else.
    const a = await applyAs(W2);
    expect((await respondToOffer(deps, owner, a.id, { action: 'ACCEPT' })).match?.status).toBe('CONFIRMED');
  });

  it('T1301: the offer reads its FAILED match (WORKER_BUSY) on both sides; the posting stays OPEN for the next answer', async () => {
    shared.busy.add(W1);
    const o = await offerTo(W1);
    await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
    const forOwner = (await listOffers(t.prisma, owner, { role: 'restaurant' }, TEST_IMAGES)).find((x) => x.id === o.id);
    expect(forOwner).toMatchObject({ status: 'ACCEPTED_BY_WORKER', match: { status: 'FAILED', failureReason: 'WORKER_BUSY' } });
    const forWorker = (await listOffers(t.prisma, worker(W1), { role: 'worker' }, TEST_IMAGES)).find((x) => x.id === o.id);
    expect(forWorker).toMatchObject({ match: { status: 'FAILED', failureReason: 'WORKER_BUSY' }, worker: null });
    expect((await t.query('SELECT status FROM posting')).rows).toEqual([{ status: 'OPEN' }]);
    // An offer nobody has accepted yet carries no match.
    const pending = await offerTo(W2);
    expect((await listOffers(t.prisma, owner, { role: 'restaurant' }, TEST_IMAGES)).find((x) => x.id === pending.id)?.match).toBeNull();
  });

  it('Workforce outage → RESERVING; the retry cron confirms with the same key', async () => {
    const o = await offerTo(W1);
    shared.down = true;
    const res = await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
    expect(res.match?.status).toBe('RESERVING');
    expect(await events('marketplace.match.confirmed')).toBe(0);
    expect(await retryReserving(deps)).toEqual({ settled: 0, pending: 1 });
    shared.down = false;
    expect(await retryReserving(deps)).toEqual({ settled: 1, pending: 0 });
    expect(new Set(shared.calls.map((c) => c.key))).toEqual(new Set([res.match!.id]));
    expect((await listMatches(t.prisma, worker(W1), { role: 'worker' }, TEST_IMAGES))[0]?.status).toBe('CONFIRMED');
  });

  describe("who's who (T1100): the worker card on the restaurant side", () => {
    const SUMMARY_KEYS = ['bio', 'cuisineTypes', 'firstName', 'galleryUrls', 'lastInitial', 'photoUrl', 'positions', 'ratingAvg', 'ratingCount', 'userId'];

    beforeEach(async () => {
      await t.query(`UPDATE worker_profile SET photo_url = $2, rating_avg = 4.5, rating_count = 2 WHERE user_id = $1`, [W1, GOOGLE_PHOTO]);
      await t.query(`UPDATE worker_profile SET photo_url = 'https://tracker.example.com/p.gif' WHERE user_id = $1`, [W2]);
    });

    it('offer created by the restaurant carries the worker; the application the worker made does not', async () => {
      const o = await offerTo(W1);
      expect(o.worker).toEqual({ userId: W1, firstName: 'Ana', lastInitial: 'R', bio: null, photoUrl: GOOGLE_PHOTO, galleryUrls: [], positions: ['SERVER'], cuisineTypes: [], ratingAvg: 4.5, ratingCount: 2 });
      expect((await applyAs(W2)).worker).toBeNull();
    });

    it('restaurant lists carry a summary per worker (one profile query per page); worker lists carry null', async () => {
      await offerTo(W1);
      await applyAs(W2);
      const spy = vi.spyOn(t.prisma.workerProfile, 'findMany');
      const list = await listOffers(t.prisma, owner, { role: 'restaurant' }, TEST_IMAGES);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
      const byWorker = new Map(list.map((o) => [o.workerUserId, o.worker]));
      expect(byWorker.get(W1)?.firstName).toBe('Ana');
      // A stored photo outside the image policy is shown as null.
      expect(byWorker.get(W2)).toMatchObject({ firstName: 'Beto', photoUrl: null });
      for (const o of list) expect(Object.keys(o.worker ?? {}).sort()).toEqual(SUMMARY_KEYS);
      const mine = await listOffers(t.prisma, worker(W1), { role: 'worker' }, TEST_IMAGES);
      expect(mine.map((o) => o.worker)).toEqual([null]);
    });

    it('a non-discoverable applicant is still shown to the restaurant; the accepted match carries the card', async () => {
      await t.query('UPDATE worker_profile SET discoverable = false WHERE user_id = $1', [W1]);
      const a = await applyAs(W1);
      expect((await listOffers(t.prisma, owner, { role: 'restaurant' }, TEST_IMAGES))[0]?.worker?.firstName).toBe('Ana');
      const res = await respondToOffer(deps, owner, a.id, { action: 'ACCEPT' });
      expect(res.offer.worker?.userId).toBe(W1);
      expect(res.match?.worker?.userId).toBe(W1);
      expect((await listMatches(t.prisma, owner, { role: 'restaurant' }, TEST_IMAGES))[0]?.worker?.photoUrl).toBe(GOOGLE_PHOTO);
      expect((await listMatches(t.prisma, worker(W1), { role: 'worker' }, TEST_IMAGES))[0]?.worker).toBeNull();
    });

    it("the worker's own answer to an offer carries no card; the restaurant's decline of an application does", async () => {
      const a = await applyAs(W2);
      expect((await respondToOffer(deps, owner, a.id, { action: 'DECLINE' })).offer.worker?.firstName).toBe('Beto');
      const o = await offerTo(W1);
      const res = await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
      expect(res.offer.worker).toBeNull();
      expect(res.match?.worker).toBeNull();
    });

    it('a worker without a profile row is shown as null, not an error', async () => {
      await applyAs(W1);
      await t.query('DELETE FROM worker_profile WHERE user_id = $1', [W1]);
      expect((await listOffers(t.prisma, owner, { role: 'restaurant' }, TEST_IMAGES))[0]?.worker).toBeNull();
    });
  });

  it('decline: only the answering side; DECLINED with an event; then it is final', async () => {
    const o = await offerTo(W1);
    await expect(respondToOffer(deps, owner, o.id, { action: 'DECLINE' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(respondToOffer(deps, worker(W2), o.id, { action: 'ACCEPT' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const res = await respondToOffer(deps, worker(W1), o.id, { action: 'DECLINE' });
    expect(res).toMatchObject({ offer: { status: 'DECLINED' }, match: null });
    expect(await events('marketplace.offer.declined')).toBe(1);
    await expect(respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('a STAFF-like token of the restaurant (no postings:write) cannot act for it', async () => {
    const staff: OfferActor = { userId: W2, tenantId: R, scopes: ['offers:write'] };
    await expect(createOffer(deps, staff, { postingId, workerUserId: W1 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const a = await applyAs(W1);
    await expect(respondToOffer(deps, staff, a.id, { action: 'ACCEPT' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(listOffers(t.prisma, staff, { role: 'restaurant' }, TEST_IMAGES)).rejects.toMatchObject({ code: 'FORBIDDEN_TENANT' });
  });

  it('expiry: past expiresAt is refused at respond time and swept by the cron', async () => {
    const o = await offerTo(W1);
    await applyAs(W2);
    const later = { ...deps, now: () => new Date('2027-03-02T12:00:01.000Z') };
    await expect(respondToOffer(later, worker(W1), o.id, { action: 'ACCEPT' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await expireOffers(t.prisma, new Date('2027-03-02T12:00:01.000Z'))).toBe(1);
    expect((await t.query(`SELECT status FROM offer ORDER BY status`)).rows).toEqual([{ status: 'EXPIRED' }, { status: 'EXPIRED' }]);
    expect(await events('marketplace.offer.expired')).toBe(2);
  });

  it('payouts gate: application and worker accept need payouts enabled', async () => {
    const o = await offerTo(W1);
    payoutsOk = false;
    await expect(applyAs(W2)).rejects.toMatchObject({ code: 'PAYOUTS_NOT_ENABLED' });
    await expect(respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' })).rejects.toMatchObject({ code: 'PAYOUTS_NOT_ENABLED' });
    expect(shared.calls).toEqual([]);
  });

  it('create rules: duplicates CONFLICT, blocked/hidden worker NOT_FOUND, unlisted restaurant NOT_FOUND, no profile UNPROCESSABLE', async () => {
    await offerTo(W1);
    await expect(offerTo(W1)).rejects.toMatchObject({ code: 'CONFLICT' });
    await t.query(`INSERT INTO block (user_id, restaurant_id, blocked_by) VALUES ($1, $2, 'WORKER')`, [W2, R]);
    await expect(offerTo(W2)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(applyAs(W2)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(createApplication(deps, worker(randomUUID()), { postingId })).rejects.toMatchObject({ code: 'UNPROCESSABLE' });
    await t.query(`UPDATE restaurant_public SET is_listed = false`);
    await t.query(`DELETE FROM block`);
    await expect(applyAs(W2)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('complete: owner only, after start, CONFIRMED → COMPLETED once, match.completed with minutes', async () => {
    const o = await offerTo(W1);
    const { match } = await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
    await expect(completeMatch(deps, owner, match!.id, {})).rejects.toMatchObject({ code: 'CONFLICT' }); // not started
    const after = { ...deps, now: () => new Date('2027-03-06T04:00:00.000Z') };
    await expect(completeMatch(after, worker(W1), match!.id, {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(completeMatch(after, owner, match!.id, { confirmedMinutes: 240 })).rejects.toMatchObject({ code: 'VALIDATION' });
    const done = await completeMatch(after, owner, match!.id, {});
    expect(done.status).toBe('COMPLETED');
    expect(done.worker?.userId).toBe(W1); // the restaurant's view carries the worker card
    expect((await completeMatch(after, owner, match!.id, {})).worker?.userId).toBe(W1);
    expect(await events('marketplace.match.completed')).toBe(1);
    const payload = (await t.query(`SELECT payload FROM outbox_event WHERE type = 'marketplace.match.completed'`)).rows[0].payload as { data: { confirmedMinutes: number } };
    expect(JSON.stringify(payload)).toContain('"confirmedMinutes":300');
    // Payments needs the frozen offer rate and the scheduled length, and the payload must satisfy the contract.
    const { EVENT_PAYLOADS } = await import('@mesero/contracts');
    const data = EVENT_PAYLOADS['marketplace.match.completed'].parse((payload as { data?: unknown }).data ?? payload);
    expect(data).toMatchObject({ hourlyRateCents: 1500, scheduledMinutes: 300, confirmedMinutes: 300 });
    expect(data.restaurantName).toBeTruthy();
    // payments.payout.created → PAID (once; a COMPLETED match only).
    const { handleEvent } = await import('../../server/events/consumer');
    const payout = {
      id: randomUUID(),
      type: 'payments.payout.created',
      schemaVersion: 1,
      occurredAt: '2027-03-07T04:00:00.000Z',
      tenantId: R,
      aggregateId: randomUUID(),
      aggregateVersion: 5,
      data: { matchId: match!.id, workerUserId: W1, cents: 7500 },
    } as const;
    expect(await handleEvent(t.prisma, payout, TEST_IMAGES)).toBe('processed');
    expect((await t.prisma.match.findUniqueOrThrow({ where: { id: match!.id } })).status).toBe('PAID');
  });

  it('T1501: a busy worker cannot apply (WORKER_BUSY, nothing created); a free one can; Calendar down lets it apply', async () => {
    calendar.busy.push(overlapping(W1));
    await expect(applyAs(W1)).rejects.toMatchObject({ code: 'WORKER_BUSY', status: 409 });
    expect((await t.query('SELECT count(*)::int AS n FROM offer')).rows[0]).toEqual({ n: 0 });
    expect(await events('marketplace.offer.created')).toBe(0);
    expect(await applyAs(W2)).toMatchObject({ kind: 'APPLICATION', status: 'APPLIED' });
    calendar.down = true;
    expect(await applyAs(W1)).toMatchObject({ kind: 'APPLICATION', status: 'APPLIED' });
  });

  it('T1501: a worker who became busy cannot accept an offer (WORKER_BUSY, no match, no booking, offer stays open)', async () => {
    const o = await offerTo(W1);
    calendar.busy.push(overlapping(W1));
    await expect(respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' })).rejects.toMatchObject({ code: 'WORKER_BUSY' });
    expect((await t.query('SELECT status FROM offer WHERE id = $1', [o.id])).rows).toEqual([{ status: 'OFFERED' }]);
    expect((await t.query('SELECT count(*)::int AS n FROM match')).rows[0]).toEqual({ n: 0 });
    expect(shared.calls).toEqual([]);
  });

  it('T1501: Calendar down on accept → the accept goes through to CONFIRMED', async () => {
    const o = await offerTo(W1);
    calendar.down = true;
    const res = await respondToOffer(deps, worker(W1), o.id, { action: 'ACCEPT' });
    expect(res.match).toMatchObject({ status: 'CONFIRMED' });
  });

  it('T1501: apply-check is busy for the caller only; Calendar down reads as not busy; unlisted restaurant NOT_FOUND', async () => {
    calendar.busy.push(overlapping(W1));
    expect(await applyCheck(deps, worker(W1), postingId)).toEqual({ busy: true });
    expect(await applyCheck(deps, worker(W2), postingId)).toEqual({ busy: false });
    calendar.down = true;
    expect(await applyCheck(deps, worker(W1), postingId)).toEqual({ busy: false });
    calendar.down = false;
    await t.query('UPDATE restaurant_public SET is_listed = false WHERE restaurant_id = $1', [R]);
    await expect(applyCheck(deps, worker(W2), postingId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
