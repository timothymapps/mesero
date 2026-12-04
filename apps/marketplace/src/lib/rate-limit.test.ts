// Rate limiter on real Postgres: counts per fixed window, resets in the next one, concurrent hits are all counted,
// keys never hold a raw IP, and RATE_LIMITED becomes a 429 problem with Retry-After.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../test/marketplace-test-db';
import { MarketplaceError } from '../server/errors';
import { toProblem } from './http';
import { enforceRateLimit, hitRateLimit, ipKey, userKey } from './rate-limit';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;
const T0 = new Date('2027-03-01T12:00:10.000Z');

run('rate limiter (real Postgres)', () => {
  let t: MarketplaceTestDb;
  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM rate_limit_bucket');
  });

  it('allows up to the limit in a window, refuses after, resets in the next window', async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await hitRateLimit(t.prisma, 'k', 3, 60, T0, () => 1));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]).toMatchObject({ count: 4, retryAfterSeconds: 50 });
    const next = await hitRateLimit(t.prisma, 'k', 3, 60, new Date(T0.getTime() + 60_000), () => 1);
    expect(next).toMatchObject({ allowed: true, count: 1 });
  });

  it('keys are independent', async () => {
    await hitRateLimit(t.prisma, 'a', 1, 60, T0, () => 1);
    expect((await hitRateLimit(t.prisma, 'b', 1, 60, T0, () => 1)).allowed).toBe(true);
  });

  it('concurrent hits are all counted (no lost updates)', async () => {
    await Promise.all(Array.from({ length: 20 }, () => hitRateLimit(t.prisma, 'c', 100, 60, T0, () => 1)));
    expect((await t.query(`SELECT count FROM rate_limit_bucket WHERE key = 'c'`)).rows[0]).toEqual({ count: 20 });
  });

  it('when sampled, purges only finished windows of the same scope', async () => {
    await hitRateLimit(t.prisma, 'gigs:ip:old', 5, 60, new Date(T0.getTime() - 2 * 3_600_000), () => 1);
    // A daily window that started hours ago is still counting: it must survive a purge.
    await hitRateLimit(t.prisma, 'reports:u:a', 5, 86_400, new Date(T0.getTime() - 5 * 3_600_000), () => 1);
    await hitRateLimit(t.prisma, 'gigs:ip:new', 5, 60, T0, () => 0);
    expect((await t.query('SELECT key FROM rate_limit_bucket ORDER BY key')).rows).toEqual([{ key: 'gigs:ip:new' }, { key: 'reports:u:a' }]);

    // A purge from the daily scope itself keeps the current day's count: the limit is not reset.
    for (let i = 0; i < 4; i++) await hitRateLimit(t.prisma, 'reports:u:a', 5, 86_400, T0, () => 0);
    expect(await hitRateLimit(t.prisma, 'reports:u:a', 5, 86_400, T0, () => 0)).toMatchObject({ allowed: false, count: 6 });
  });

  it('enforceRateLimit throws RATE_LIMITED with a retry time; toProblem answers 429 + Retry-After', async () => {
    await enforceRateLimit(t.prisma, 'e', 1, 60, T0);
    const err = await enforceRateLimit(t.prisma, 'e', 1, 60, T0).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MarketplaceError);
    const res = toProblem(err);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('50');
    expect(await res.json()).toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('rate-limit keys', () => {
  it('ipKey never contains the IP and changes by day', () => {
    const k1 = ipKey('gigs', '203.0.113.7', T0);
    expect(k1).not.toContain('203.0.113.7');
    expect(k1).toMatch(/^gigs:ip:[0-9a-f]{32}$/);
    expect(ipKey('gigs', '203.0.113.7', T0)).toBe(k1);
    expect(ipKey('gigs', '203.0.113.7', new Date(T0.getTime() + 86_400_000))).not.toBe(k1);
  });
  it('userKey scopes by restaurant', () => {
    expect(userKey('search', 'u1', 'r1')).toBe('search:u:u1:r:r1');
    expect(userKey('search', 'u1')).toBe('search:u:u1');
  });
});
