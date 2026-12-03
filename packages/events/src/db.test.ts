import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryBus, consumeOnce, drainOutbox, enqueue, type EventBus } from './index';
import { TEST_DB_URL, createTestDb, type TestDb } from './test-db';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const T0 = '2027-01-15T22:00:00.000Z';
const T1 = '2027-01-16T02:00:00.000Z';

const rating = (matchId: string, stars = 5) => ({
  type: 'marketplace.rating.created' as const,
  aggregateId: matchId,
  aggregateVersion: 1,
  data: { matchId, stars },
});
const shift = (shiftId: string, version: number) => ({
  type: 'workforce.shift.changed' as const,
  aggregateId: shiftId,
  aggregateVersion: version,
  tenantId: 'rest-1',
  data: { shiftId, restaurantId: 'rest-1', staffId: null, userId: null, startAt: T0, endAt: T1, positionId: 'p1', version },
});

describe.skipIf(!TEST_DB_URL)('outbox + consumer against Postgres', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.pool.query('TRUNCATE outbox_event, processed_event');
  });

  const count = async (sql: string) => Number((await t.pool.query<{ n: string }>(sql)).rows[0]!.n);

  describe('enqueue', () => {
    it('validates the payload against the contract', async () => {
      await expect(
        t.db.transaction((tx) => enqueue(t.db.sql(tx), { ...rating('m1'), data: { matchId: 'm1', stars: 9 } })),
      ).rejects.toThrow();
      expect(await count('SELECT count(*) n FROM outbox_event')).toBe(0);
    });

    it('rolls back with the business transaction', async () => {
      await expect(
        t.db.transaction(async (tx) => {
          await enqueue(t.db.sql(tx), rating('m1'));
          throw new Error('business rule failed');
        }),
      ).rejects.toThrow('business rule failed');
      expect(await count('SELECT count(*) n FROM outbox_event')).toBe(0);
    });
  });

  describe('drainOutbox', () => {
    it('publishes each event once and marks it published', async () => {
      await t.db.transaction(async (tx) => {
        await enqueue(t.db.sql(tx), rating('m1'));
        await enqueue(t.db.sql(tx), rating('m2', 4));
      });
      const bus = new InMemoryBus();
      expect(await drainOutbox({ db: t.db, bus })).toEqual({ ran: true, published: 2, failed: 0, deferred: 0 });
      expect(await drainOutbox({ db: t.db, bus })).toMatchObject({ published: 0 });
      expect(bus.published.map((e) => e.data)).toEqual([
        { matchId: 'm1', stars: 5 },
        { matchId: 'm2', stars: 4 },
      ]);
      expect(bus.published[0]!.occurredAt).toMatch(/Z$/);
    });

    it('bus failure: defers the rest of that aggregate, then drains in order', async () => {
      await t.db.transaction(async (tx) => {
        await enqueue(t.db.sql(tx), shift('A', 1));
        await enqueue(t.db.sql(tx), shift('A', 2));
        await enqueue(t.db.sql(tx), shift('B', 1));
      });
      const seen: string[] = [];
      let failA = true;
      const bus: EventBus = {
        async publish(e) {
          if (failA && e.aggregateId === 'A') throw new Error('bus down');
          seen.push(`${e.aggregateId}${e.aggregateVersion}`);
        },
      };
      expect(await drainOutbox({ db: t.db, bus })).toEqual({ ran: true, published: 1, failed: 1, deferred: 1 });
      expect(seen).toEqual(['B1']);
      expect(await count(`SELECT attempts n FROM outbox_event WHERE aggregate_id='A' AND aggregate_version=1`)).toBe(1);

      failA = false;
      expect(await drainOutbox({ db: t.db, bus })).toMatchObject({ published: 2, failed: 0 });
      expect(seen).toEqual(['B1', 'A1', 'A2']);
    });

    it('concurrent drains never publish an event twice', async () => {
      await t.db.transaction(async (tx) => {
        for (let i = 0; i < 20; i++) await enqueue(t.db.sql(tx), rating(`m${i}`));
      });
      const published = new Map<string, number>();
      const bus: EventBus = {
        async publish(e) {
          await sleep(10);
          published.set(e.id, (published.get(e.id) ?? 0) + 1);
        },
      };
      const results = await Promise.all([1, 2, 3, 4].map(() => drainOutbox({ db: t.db, bus, batch: 100 })));
      expect(results.reduce((n, r) => n + r.published, 0)).toBe(20);
      expect(results.filter((r) => !r.ran).length).toBeGreaterThan(0);
      expect([...published.values()].every((n) => n === 1)).toBe(true);
      expect(published.size).toBe(20);
    });
  });

  describe('consumeOnce', () => {
    const env = (aggregateId: string, version: number, id = randomUUID()): EventEnvelope => ({
      id,
      type: 'workforce.shift.changed',
      schemaVersion: 1,
      occurredAt: T0,
      aggregateId,
      aggregateVersion: version,
      data: {},
    });

    it('ignores duplicate delivery', async () => {
      const e = env('S', 1);
      let calls = 0;
      const h = async () => {
        calls++;
      };
      expect(await consumeOnce(t.db, e, h)).toBe('processed');
      expect(await consumeOnce(t.db, e, h)).toBe('duplicate');
      expect(calls).toBe(1);
    });

    it('ignores out-of-order (non-newer) versions', async () => {
      const applied: number[] = [];
      const h = async (_tx: unknown, e: EventEnvelope) => {
        applied.push(e.aggregateVersion);
      };
      expect(await consumeOnce(t.db, env('S', 2), h)).toBe('processed');
      expect(await consumeOnce(t.db, env('S', 1), h)).toBe('stale');
      expect(await consumeOnce(t.db, env('S', 2), h)).toBe('stale');
      expect(await consumeOnce(t.db, env('S', 3), h)).toBe('processed');
      expect(applied).toEqual([2, 3]);
    });

    it('records nothing when the handler throws, so a retry processes it', async () => {
      const e = env('S', 1);
      await expect(
        consumeOnce(t.db, e, async () => {
          throw new Error('handler failed');
        }),
      ).rejects.toThrow('handler failed');
      expect(await count('SELECT count(*) n FROM processed_event')).toBe(0);
      expect(await consumeOnce(t.db, e, async () => {})).toBe('processed');
    });

    it('handler writes commit atomically with the processed marker', async () => {
      await t.pool.query('CREATE TABLE IF NOT EXISTS side_effect (event_id text PRIMARY KEY)');
      const e = env('S', 1);
      await consumeOnce(t.db, e, async (tx, ev) => {
        await tx.query('INSERT INTO side_effect VALUES ($1)', [ev.id]);
      });
      expect(await count(`SELECT count(*) n FROM side_effect WHERE event_id='${e.id}'`)).toBe(1);
    });

    it('concurrent deliveries of the same event run the handler once', async () => {
      const e = env('S', 1);
      let calls = 0;
      const h = async () => {
        calls++;
        await sleep(20);
      };
      const results = await Promise.all([1, 2, 3].map(() => consumeOnce(t.db, e, h)));
      expect(results.filter((r) => r === 'processed')).toHaveLength(1);
      expect(calls).toBe(1);
    });
  });

  it('end to end: enqueue → drain → in-memory bus → consumeOnce (duplicate delivery absorbed)', async () => {
    const bus = new InMemoryBus();
    const handled: string[] = [];
    bus.subscribe('*', async (e) => {
      for (let i = 0; i < 2; i++) {
        await consumeOnce(t.db, e, async () => {
          handled.push(e.id);
        });
      }
    });
    await t.db.transaction((tx) => enqueue(t.db.sql(tx), rating('m9')));
    await drainOutbox({ db: t.db, bus });
    expect(handled).toHaveLength(1);
  });
});
