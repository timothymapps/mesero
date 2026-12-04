// T600 on real Postgres: the hand-written constraints of 001_marketplace_manual reject bad rows with the expected
// SQLSTATE (23514 check, 23505 unique), the live-match-per-shift index frees the shift after FAILED/CANCELLED,
// the trigram index is usable, and Prisma sessions run in UTC.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../test/marketplace-test-db';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const W = '00000000-0000-4000-8000-0000000000e1';
const W2 = '00000000-0000-4000-8000-0000000000e2';
const START = '2027-03-05T13:00:00Z';
const END = '2027-03-05T17:00:00Z';

run('marketplace constraints (real Postgres)', () => {
  let t: MarketplaceTestDb;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query(
      'DELETE FROM rating; DELETE FROM match; DELETE FROM offer; DELETE FROM posting; DELETE FROM worker_profile; DELETE FROM report; DELETE FROM block; DELETE FROM recommendation',
    );
    await t.query(
      `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, is_listed, version, updated_at)
       VALUES ($1, 'La Placita', 'la-placita', 'SAN_JUAN', 'POOLED', true, 1, now()) ON CONFLICT DO NOTHING`,
      [R],
    );
  });

  /** Runs SQL expecting a failure; returns { code, constraint }. */
  async function fails(sql: string, params?: unknown[]): Promise<{ code: string; constraint?: string }> {
    try {
      await t.query(sql, params);
    } catch (e) {
      const err = e as { code: string; constraint?: string };
      return { code: err.code, constraint: err.constraint };
    }
    throw new Error(`expected failure: ${sql}`);
  }

  async function posting(over: { start?: string; end?: string; rate?: number; shiftId?: string } = {}) {
    const id = randomUUID();
    await t.query(
      `INSERT INTO posting (id, restaurant_id, shift_id, position_code, start_at, end_at, hourly_rate_cents, tip_policy)
       VALUES ($1, $2, $3, 'SERVER', $4, $5, $6, 'POOLED')`,
      [id, R, over.shiftId ?? randomUUID(), over.start ?? START, over.end ?? END, over.rate ?? 1500],
    );
    return id;
  }

  async function offer(postingId: string, worker = W, kind = 'OFFER', status = 'OFFERED') {
    const id = randomUUID();
    await t.query(
      `INSERT INTO offer (id, posting_id, kind, restaurant_id, worker_user_id, status, hourly_rate_cents, tip_policy, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1500, 'POOLED', now() + interval '1 day')`,
      [id, postingId, kind, R, worker, status],
    );
    return id;
  }

  async function match(offerId: string, shiftId: string, worker = W, status = 'RESERVING') {
    const id = randomUUID();
    await t.query(
      `INSERT INTO match (id, offer_id, restaurant_id, worker_user_id, shift_id, status, confirmed_at)
       VALUES ($1, $2, $3, $4, $5, $6::"MatchStatus", CASE WHEN $6::"MatchStatus" IN ('CONFIRMED','COMPLETED','PAID') THEN now() END)`,
      [id, offerId, R, worker, shiftId, status],
    );
    return id;
  }

  async function profile(cols: Record<string, unknown>) {
    const base: Record<string, unknown> = { user_id: randomUUID(), first_name: 'Ana', last_initial: 'R', updated_at: new Date() };
    const row = { ...base, ...cols };
    const keys = Object.keys(row);
    return t.query(
      `INSERT INTO worker_profile (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
      keys.map((k) => row[k]),
    );
  }

  describe('posting', () => {
    it('needs the restaurant in the local read model (FK)', async () => {
      expect(
        await fails(
          `INSERT INTO posting (id, restaurant_id, shift_id, position_code, start_at, end_at, hourly_rate_cents, tip_policy)
           VALUES ($1, '00000000-0000-4000-8000-0000000000ff', $2, 'SERVER', $3, $4, 1500, 'POOLED')`,
          [randomUUID(), randomUUID(), START, END],
        ),
      ).toEqual({ code: '23503', constraint: 'posting_restaurant_id_fkey' });
    });
    it('accepts a valid posting', async () => {
      await expect(posting()).resolves.toBeTypeOf('string');
    });
    it('rejects end <= start', async () => {
      expect(await fails(`INSERT INTO posting (id, restaurant_id, shift_id, position_code, start_at, end_at, hourly_rate_cents, tip_policy)
        VALUES ('${randomUUID()}', '${R}', '${randomUUID()}', 'SERVER', '${END}', '${START}', 1500, 'POOLED')`)).toEqual({
        code: '23514',
        constraint: 'posting_time_valid',
      });
    });
    it('rejects a zero or negative rate', async () => {
      for (const rate of [0, -100]) {
        await expect(posting({ rate })).rejects.toMatchObject({ code: '23514', constraint: 'posting_rate_positive' });
      }
    });
    it('one posting per shift', async () => {
      const shiftId = randomUUID();
      await posting({ shiftId });
      await expect(posting({ shiftId })).rejects.toMatchObject({ code: '23505' });
    });
  });

  describe('offer', () => {
    it('one offer per worker per posting', async () => {
      const p = await posting();
      await offer(p);
      await expect(offer(p, W, 'APPLICATION', 'APPLIED')).rejects.toMatchObject({ code: '23505' });
      await expect(offer(p, W2)).resolves.toBeTypeOf('string');
    });
    it('an OFFER is never APPLIED and an APPLICATION is never OFFERED', async () => {
      const p = await posting();
      await expect(offer(p, W, 'OFFER', 'APPLIED')).rejects.toMatchObject({ code: '23514', constraint: 'offer_kind_status' });
      await expect(offer(p, W, 'APPLICATION', 'OFFERED')).rejects.toMatchObject({ code: '23514', constraint: 'offer_kind_status' });
      await expect(offer(p, W, 'APPLICATION', 'ACCEPTED_BY_RESTAURANT')).resolves.toBeTypeOf('string');
    });
    it('rejects a non-positive frozen rate and an expiry not after creation', async () => {
      const p = await posting();
      expect(
        await fails(
          `INSERT INTO offer (id, posting_id, kind, restaurant_id, worker_user_id, status, hourly_rate_cents, tip_policy, expires_at)
           VALUES ($1, $2, 'OFFER', $3, $4, 'OFFERED', 0, 'POOLED', now() + interval '1 day')`,
          [randomUUID(), p, R, W],
        ),
      ).toEqual({ code: '23514', constraint: 'offer_rate_positive' });
      expect(
        await fails(
          `INSERT INTO offer (id, posting_id, kind, restaurant_id, worker_user_id, status, hourly_rate_cents, tip_policy, expires_at)
           VALUES ($1, $2, 'OFFER', $3, $4, 'OFFERED', 1500, 'POOLED', now())`,
          [randomUUID(), p, R, W],
        ),
      ).toEqual({ code: '23514', constraint: 'offer_expiry_after_creation' });
    });
    it('deleting a posting cascades to its offers', async () => {
      const p = await posting();
      await offer(p);
      await t.query('DELETE FROM posting WHERE id = $1', [p]);
      expect((await t.query('SELECT count(*)::int AS n FROM offer')).rows[0]).toEqual({ n: 0 });
    });
  });

  describe('match_one_confirmed_per_shift', () => {
    it('a second live match for the same shift is rejected', async () => {
      const shift = randomUUID();
      const p = await posting({ shiftId: shift });
      await match(await offer(p, W), shift, W, 'CONFIRMED');
      await expect(match(await offer(p, W2), shift, W2, 'RESERVING')).rejects.toMatchObject({
        code: '23505',
        constraint: 'match_one_confirmed_per_shift',
      });
    });
    it.each(['FAILED', 'CANCELLED'])('a %s match frees the shift for another match', async (terminal) => {
      const shift = randomUUID();
      const p = await posting({ shiftId: shift });
      await match(await offer(p, W), shift, W, terminal);
      await expect(match(await offer(p, W2), shift, W2, 'RESERVING')).resolves.toBeTypeOf('string');
    });
    it('one match per offer', async () => {
      const shift = randomUUID();
      const o = await offer(await posting({ shiftId: shift }));
      await match(o, shift, W, 'FAILED');
      await expect(match(o, shift, W, 'RESERVING')).rejects.toMatchObject({ code: '23505' });
    });
    it('CONFIRMED needs confirmed_at, COMPLETED needs completed_at', async () => {
      const shift = randomUUID();
      const o = await offer(await posting({ shiftId: shift }));
      expect(
        await fails(
          `INSERT INTO match (id, offer_id, restaurant_id, worker_user_id, shift_id, status) VALUES ($1, $2, $3, $4, $5, 'CONFIRMED')`,
          [randomUUID(), o, R, W, shift],
        ),
      ).toEqual({ code: '23514', constraint: 'match_confirmed_at' });
      expect(
        await fails(
          `INSERT INTO match (id, offer_id, restaurant_id, worker_user_id, shift_id, status, confirmed_at)
           VALUES ($1, $2, $3, $4, $5, 'COMPLETED', now())`,
          [randomUUID(), o, R, W, shift],
        ),
      ).toEqual({ code: '23514', constraint: 'match_completed_at' });
    });
  });

  describe('rating', () => {
    it('stars between 1 and 5, one rating per side per match', async () => {
      const shift = randomUUID();
      const m = await match(await offer(await posting({ shiftId: shift })), shift, W, 'CONFIRMED');
      const rate = (stars: number, role = 'WORKER') =>
        t.query(`INSERT INTO rating (id, match_id, rater_role, stars) VALUES ($1, $2, $3, $4)`, [randomUUID(), m, role, stars]);
      for (const stars of [0, 6]) {
        await expect(rate(stars)).rejects.toMatchObject({ code: '23514', constraint: 'rating_stars' });
      }
      await rate(5);
      await expect(rate(4)).rejects.toMatchObject({ code: '23505' });
      await expect(rate(1, 'RESTAURANT')).resolves.toBeDefined();
    });
  });

  describe('worker_profile', () => {
    it('accepts a full valid profile and defaults discoverable to false', async () => {
      const id = randomUUID();
      await profile({
        user_id: id,
        positions: '{SERVER,BARTENDER}',
        town_codes: '{SAN_JUAN}',
        preferred_days: '{0,5,6}',
        max_hours_per_week: 40,
        min_hourly_cents: 1200,
        min_shift_minutes: 240,
        max_shift_minutes: 480,
      });
      expect((await t.query('SELECT discoverable, phone_verified FROM worker_profile WHERE user_id = $1', [id])).rows[0]).toEqual({
        discoverable: false,
        phone_verified: false,
      });
    });
    it.each([
      [{ last_initial: 'Ro' }, 'worker_profile_last_initial'],
      [{ last_initial: '' }, 'worker_profile_last_initial'],
      [{ first_name: '  ' }, 'worker_profile_first_name'],
      [{ preferred_days: '{0,7}' }, 'worker_profile_days'],
      [{ max_hours_per_week: 0 }, 'worker_profile_max_hours'],
      [{ max_hours_per_week: 169 }, 'worker_profile_max_hours'],
      [{ min_hourly_cents: 0 }, 'worker_profile_min_rate'],
      [{ min_shift_minutes: 0 }, 'worker_profile_min_shift'],
      [{ max_shift_minutes: 1441 }, 'worker_profile_max_shift'],
      [{ min_shift_minutes: 480, max_shift_minutes: 240 }, 'worker_profile_shift_order'],
      [{ rating_avg: 0.5, rating_count: 1 }, 'worker_profile_rating'],
      [{ rating_count: -1 }, 'worker_profile_rating'],
    ] as const)('rejects %o (%s)', async (cols, constraint) => {
      await expect(profile(cols)).rejects.toMatchObject({ code: '23514', constraint });
    });
    it('the trigram index serves a similarity search on name + bio', async () => {
      await profile({ first_name: 'Marisol', bio: 'Bartender con experiencia en coctelería' });
      await profile({ first_name: 'Pedro', bio: 'Cocinero de línea' });
      await t.query('SET enable_seqscan = off');
      try {
        const plan = (
          await t.query(`EXPLAIN SELECT first_name FROM worker_profile WHERE (first_name || ' ' || coalesce(bio, '')) ILIKE '%cocte%'`)
        ).rows.map((r: { 'QUERY PLAN': string }) => r['QUERY PLAN']);
        expect(plan.join('\n')).toContain('worker_profile_name_trgm');
        const rows = (
          await t.query(`SELECT first_name FROM worker_profile WHERE (first_name || ' ' || coalesce(bio, '')) ILIKE '%cocte%'`)
        ).rows;
        expect(rows).toEqual([{ first_name: 'Marisol' }]);
      } finally {
        await t.query('RESET enable_seqscan');
      }
    });
  });

  describe('small enumerations and reports', () => {
    it('block.blocked_by is WORKER or RESTAURANT', async () => {
      await t.query(`INSERT INTO block (user_id, restaurant_id, blocked_by) VALUES ($1, $2, 'WORKER')`, [W, R]);
      expect(
        await fails(`INSERT INTO block (user_id, restaurant_id, blocked_by) VALUES ($1, $2, 'ADMIN')`, [W2, R]),
      ).toEqual({ code: '23514', constraint: 'block_blocked_by' });
    });
    it('recommendation.mode is FILL_GAPS or PREFERENCES', async () => {
      expect(
        await fails(`INSERT INTO recommendation (id, mode, subject_id, candidate_id, score, reasons) VALUES ($1, 'OTHER', 's', 'c', 1, '{}')`, [
          randomUUID(),
        ]),
      ).toEqual({ code: '23514', constraint: 'recommendation_mode' });
    });
    it('a report names exactly one target', async () => {
      const report = (user: string | null, restaurant: string | null) =>
        t.query(`INSERT INTO report (id, reporter_id, target_user_id, target_restaurant_id, reason) VALUES ($1, $2, $3, $4, 'spam')`, [
          randomUUID(),
          W,
          user,
          restaurant,
        ]);
      await expect(report(W2, null)).resolves.toBeDefined();
      await expect(report(null, R)).resolves.toBeDefined();
      await expect(report(null, null)).rejects.toMatchObject({ code: '23514', constraint: 'report_one_target' });
      await expect(report(W2, R)).rejects.toMatchObject({ code: '23514', constraint: 'report_one_target' });
    });
  });

  describe('Prisma client', () => {
    it('session timezone is UTC and a Prisma write round-trips unchanged', async () => {
      const [row] = await t.prisma.$queryRawUnsafe<{ tz: string }[]>("SELECT current_setting('TimeZone') AS tz");
      expect(row?.tz).toBe('UTC');
      const p = await t.prisma.posting.create({
        data: {
          restaurantId: R,
          shiftId: randomUUID(),
          positionCode: 'COOK',
          startAt: new Date(START),
          endAt: new Date(END),
          hourlyRateCents: 1800,
          tipPolicy: 'NONE',
        },
      });
      const raw = (await t.query(`SELECT to_char(start_at AT TIME ZONE 'UTC', 'HH24:MI') AS s FROM posting WHERE id = $1`, [p.id])).rows[0];
      expect(raw).toEqual({ s: '13:00' });
      expect(p.status).toBe('OPEN');
      expect(p.version).toBe(1);
    });
  });
});
