// T601 on real Postgres: core.restaurant.updated → RestaurantPublic and calendar.availability.updated →
// WorkerAvailability. Duplicate and out-of-order deliveries change nothing; ratings are never overwritten;
// withdrawn shares remove availability; a slug moving between restaurants out of order never wedges the consumer.
// T1400: the same event replaces the worker's own row (WorkerOwnAvailability), shared or not.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { GOOGLE_PHOTO, TEST_IMAGES } from '../../test/images';
import { handleEvent } from './consumer';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const R1 = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const R3 = '00000000-0000-4000-8000-0000000000a3';
const ANA = '00000000-0000-4000-8000-0000000000e1';
const NOW = '2027-03-01T12:00:00.000Z';
const W1 = { startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' };
const W2 = { startAt: '2027-03-06T13:00:00.000Z', endAt: '2027-03-06T21:00:00.000Z' };

function restaurantEvent(
  restaurantId: string,
  version: number,
  over: Partial<{ name: string; slug: string; townCode: string; tipPolicy: 'POOLED' | 'INDIVIDUAL' | 'NONE'; isListed: boolean; cuisineTypes: string[] }> = {},
  id: string = randomUUID(),
): EventEnvelope {
  return {
    id,
    type: 'core.restaurant.updated',
    schemaVersion: 1,
    occurredAt: NOW,
    tenantId: restaurantId,
    aggregateId: restaurantId,
    aggregateVersion: version,
    data: {
      restaurantId,
      name: over.name ?? 'La Placita',
      slug: over.slug ?? `slug-${restaurantId.slice(-2)}`,
      townCode: over.townCode ?? 'SAN_JUAN',
      description: null,
      logoUrl: null,
      tipPolicy: over.tipPolicy ?? 'POOLED',
      tipNote: 'Pozo común entre meseros',
      isListed: over.isListed ?? true,
      // Left out unless given, as an event from a Core before T1700.
      ...(over.cuisineTypes ? { cuisineTypes: over.cuisineTypes } : {}),
      version,
    },
  };
}

type Win = { startAt: string; endAt: string };

/** `ownWindows` undefined → the field is left out, as an event from a Calendar before T1400. */
function availabilityEvent(version: number, sharedWith: string[], windows: Win[], ownWindows?: Win[]): EventEnvelope {
  return {
    id: randomUUID(),
    type: 'calendar.availability.updated',
    schemaVersion: 1,
    occurredAt: NOW,
    aggregateId: ANA,
    aggregateVersion: version,
    data: { userId: ANA, sharedWith, windows, ...(ownWindows ? { ownWindows } : {}) },
  };
}

run('marketplace consumer (real Postgres)', () => {
  let t: MarketplaceTestDb;
  const apply = (e: EventEnvelope) => handleEvent(t.prisma, e, TEST_IMAGES);

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM restaurant_public; DELETE FROM worker_availability; DELETE FROM worker_own_availability; DELETE FROM processed_event');
  });

  const restaurants = async () =>
    (await t.query('SELECT restaurant_id, name, slug, town_code, tip_policy, tip_note, is_listed, version, rating_avg, rating_count FROM restaurant_public ORDER BY restaurant_id'))
      .rows;
  const availability = async () =>
    (await t.query('SELECT restaurant_id, windows, version FROM worker_availability WHERE user_id = $1 ORDER BY restaurant_id', [ANA])).rows as {
      restaurant_id: string;
      windows: unknown;
      version: number;
    }[];

  const ownAvailability = async () =>
    (await t.query('SELECT user_id, windows, version FROM worker_own_availability ORDER BY user_id')).rows as {
      user_id: string;
      windows: unknown;
      version: number;
    }[];

  describe('core.restaurant.updated', () => {
    it('stores the logo only when it passes the image URL rule (T1100)', async () => {
      const withLogo = (version: number, logoUrl: string) => {
        const e = restaurantEvent(R1, version);
        return { ...e, data: { ...(e.data as object), logoUrl } };
      };
      const logo = async () => (await t.query('SELECT logo_url FROM restaurant_public WHERE restaurant_id = $1', [R1])).rows[0]?.logo_url;
      expect(await apply(withLogo(1, GOOGLE_PHOTO))).toBe('processed');
      expect(await logo()).toBe(GOOGLE_PHOTO);
      expect(await apply(withLogo(2, 'https://tracker.example.com/pixel.gif'))).toBe('processed');
      expect(await logo()).toBeNull();
    });

    it('stores the photos of the place and the menu under the image URL rule; an older event without them keeps them (T1701)', async () => {
      const PLACE_2 = 'https://lh3.googleusercontent.com/a/place-2';
      const withPhotos = (version: number, data: object) => {
        const e = restaurantEvent(R1, version);
        return { ...e, data: { ...(e.data as object), ...data } };
      };
      const photos = async () =>
        (await t.query('SELECT place_photo_urls, menu_url FROM restaurant_public WHERE restaurant_id = $1', [R1])).rows[0] as {
          place_photo_urls: string[];
          menu_url: string | null;
        };
      expect(await apply(withPhotos(1, { placePhotoUrls: [PLACE_2, GOOGLE_PHOTO], menuUrl: GOOGLE_PHOTO }))).toBe('processed');
      expect(await photos()).toEqual({ place_photo_urls: [PLACE_2, GOOGLE_PHOTO], menu_url: GOOGLE_PHOTO });
      expect(await apply(withPhotos(2, { placePhotoUrls: ['https://tracker.example.com/p.gif', PLACE_2], menuUrl: 'https://tracker.example.com/m.png' }))).toBe(
        'processed',
      );
      expect(await photos()).toEqual({ place_photo_urls: [PLACE_2], menu_url: null });
      // An event from a Core before T1701 has no photo fields: the stored ones stay.
      expect(await apply(restaurantEvent(R1, 3))).toBe('processed');
      expect(await photos()).toEqual({ place_photo_urls: [PLACE_2], menu_url: null });
      // Explicit empty values clear them.
      expect(await apply(withPhotos(4, { placePhotoUrls: [], menuUrl: null }))).toBe('processed');
      expect(await photos()).toEqual({ place_photo_urls: [], menu_url: null });
    });

    it('creates then updates the public face', async () => {
      expect(await apply(restaurantEvent(R1, 1))).toBe('processed');
      expect(await restaurants()).toEqual([
        {
          restaurant_id: R1,
          name: 'La Placita',
          slug: 'slug-a1',
          town_code: 'SAN_JUAN',
          tip_policy: 'POOLED',
          tip_note: 'Pozo común entre meseros',
          is_listed: true,
          version: 1,
          rating_avg: null,
          rating_count: 0,
        },
      ]);
      expect(await apply(restaurantEvent(R1, 2, { name: 'La Placita Nueva', townCode: 'PONCE', tipPolicy: 'NONE', isListed: false }))).toBe(
        'processed',
      );
      expect((await restaurants())[0]).toMatchObject({ name: 'La Placita Nueva', town_code: 'PONCE', tip_policy: 'NONE', is_listed: false, version: 2 });
    });

    it('stores the cuisine types (T1700); an event without them leaves [] on a new row and keeps a stored list', async () => {
      const cuisines = async (id: string) =>
        (await t.query('SELECT cuisine_types FROM restaurant_public WHERE restaurant_id = $1', [id])).rows[0]?.cuisine_types;
      // Older event (no field) creates the row with an empty list.
      expect(await apply(restaurantEvent(R2, 1))).toBe('processed');
      expect(await cuisines(R2)).toEqual([]);
      // The restaurant's cuisines arrive with the next event.
      expect(await apply(restaurantEvent(R1, 1, { cuisineTypes: ['CRIOLLA', 'MARISCOS'] }))).toBe('processed');
      expect(await cuisines(R1)).toEqual(['CRIOLLA', 'MARISCOS']);
      // A newer event without the field (an old Core instance mid-deploy) does not wipe them.
      expect(await apply(restaurantEvent(R1, 2, { name: 'Renombrado' }))).toBe('processed');
      expect(await cuisines(R1)).toEqual(['CRIOLLA', 'MARISCOS']);
      // An explicit empty list clears them.
      expect(await apply(restaurantEvent(R1, 3, { cuisineTypes: [] }))).toBe('processed');
      expect(await cuisines(R1)).toEqual([]);
    });

    it('refuses a payload with an unknown cuisine or more than 5 (the bus retries, nothing is recorded)', async () => {
      await expect(apply(restaurantEvent(R1, 1, { cuisineTypes: ['SUSHI'] }))).rejects.toThrow();
      await expect(apply(restaurantEvent(R1, 1, { cuisineTypes: ['CRIOLLA', 'TIPICA', 'BAR', 'FUSION', 'ITALIANA', 'MEXICANA'] }))).rejects.toThrow();
      expect(await restaurants()).toEqual([]);
    });

    it('a duplicate delivery is ignored', async () => {
      const e = restaurantEvent(R1, 1);
      await apply(e);
      expect(await apply({ ...e, data: { ...(e.data as object), name: 'Otro' } })).toBe('duplicate');
      expect((await restaurants())[0]).toMatchObject({ name: 'La Placita' });
    });

    it('an out-of-order (older) update does not regress the row', async () => {
      await apply(restaurantEvent(R1, 3, { name: 'Nuevo' }));
      expect(await apply(restaurantEvent(R1, 2, { name: 'Viejo' }))).toBe('stale');
      expect((await restaurants())[0]).toMatchObject({ name: 'Nuevo', version: 3 });
    });

    it('never overwrites Marketplace ratings', async () => {
      await apply(restaurantEvent(R1, 1));
      await t.query('UPDATE restaurant_public SET rating_avg = 4.5, rating_count = 8 WHERE restaurant_id = $1', [R1]);
      await apply(restaurantEvent(R1, 2, { name: 'Renombrado' }));
      expect((await restaurants())[0]).toMatchObject({ name: 'Renombrado', rating_avg: 4.5, rating_count: 8 });
    });

    it('a slug handed from one restaurant to another, delivered out of order, settles correctly', async () => {
      await apply(restaurantEvent(R1, 1, { slug: 'el-coqui' }));
      // R2 takes "el-coqui" before R1's rename to "el-coqui-viejo" arrives.
      expect(await apply(restaurantEvent(R2, 1, { slug: 'el-coqui' }))).toBe('processed');
      expect((await restaurants()).map((r) => r.slug)).toEqual([`~${R1}~`, 'el-coqui']);
      await apply(restaurantEvent(R1, 2, { slug: 'el-coqui-viejo' }));
      expect((await restaurants()).map((r) => r.slug)).toEqual(['el-coqui-viejo', 'el-coqui']);
    });

    it('two parked holders never collide', async () => {
      await apply(restaurantEvent(R1, 1, { slug: 'a' }));
      await apply(restaurantEvent(R2, 1, { slug: 'b' }));
      await apply(restaurantEvent(R3, 1, { slug: 'a' }));
      await apply(restaurantEvent(R3, 2, { slug: 'b' }));
      expect((await restaurants()).map((r) => r.slug)).toEqual([`~${R1}~`, `~${R2}~`, 'b']);
    });
  });

  describe('calendar.availability.updated', () => {
    it('writes one row per shared restaurant with the windows', async () => {
      expect(await apply(availabilityEvent(1, [R1, R2], [W1, W2]))).toBe('processed');
      expect(await availability()).toEqual([
        { restaurant_id: R1, windows: [W1, W2], version: 1 },
        { restaurant_id: R2, windows: [W1, W2], version: 1 },
      ]);
    });

    it('withdrawing a share removes that restaurant’s row; new windows replace old ones', async () => {
      await apply(availabilityEvent(1, [R1, R2], [W1]));
      await apply(availabilityEvent(2, [R2, R3], [W2]));
      expect(await availability()).toEqual([
        { restaurant_id: R2, windows: [W2], version: 2 },
        { restaurant_id: R3, windows: [W2], version: 2 },
      ]);
    });

    it('sharing with nobody removes every row', async () => {
      await apply(availabilityEvent(1, [R1], [W1]));
      await apply(availabilityEvent(2, [], [W1]));
      expect(await availability()).toEqual([]);
    });

    it('duplicate restaurant ids in sharedWith are written once', async () => {
      await apply(availabilityEvent(1, [R1, R1], [W1]));
      expect(await availability()).toHaveLength(1);
    });

    it('an out-of-order (older) update does not bring back a withdrawn share', async () => {
      await apply(availabilityEvent(3, [R2], [W2]));
      expect(await apply(availabilityEvent(2, [R1, R2], [W1]))).toBe('stale');
      expect(await availability()).toEqual([{ restaurant_id: R2, windows: [W2], version: 3 }]);
    });

    it('a redelivered event is a duplicate', async () => {
      const e = availabilityEvent(1, [R1], [W1]);
      await apply(e);
      expect(await apply(e)).toBe('duplicate');
      expect(await availability()).toHaveLength(1);
    });

    describe('own row (T1400)', () => {
      it('a worker who shares with nobody still gets an own row, and no shared rows', async () => {
        expect(await apply(availabilityEvent(1, [], [W1, W2], [W1, W2]))).toBe('processed');
        expect(await ownAvailability()).toEqual([{ user_id: ANA, windows: [W1, W2], version: 1 }]);
        expect(await availability()).toEqual([]);
      });

      it('a newer event replaces the own row; shared rows are written exactly as before', async () => {
        await apply(availabilityEvent(1, [R1, R2], [W1], [W1]));
        await apply(availabilityEvent(2, [R2], [W2], [W2]));
        expect(await ownAvailability()).toEqual([{ user_id: ANA, windows: [W2], version: 2 }]);
        expect(await availability()).toEqual([{ restaurant_id: R2, windows: [W2], version: 2 }]);
        // Clearing every rule leaves an own row with no windows (the reader treats it as "no availability").
        await apply(availabilityEvent(3, [R2], [], []));
        expect(await ownAvailability()).toEqual([{ user_id: ANA, windows: [], version: 3 }]);
        expect(await availability()).toEqual([{ restaurant_id: R2, windows: [], version: 3 }]);
      });

      it('ownWindows, when present, is what the own row stores', async () => {
        await apply(availabilityEvent(1, [R1], [W1], [W1, W2]));
        expect(await ownAvailability()).toEqual([{ user_id: ANA, windows: [W1, W2], version: 1 }]);
        expect(await availability()).toEqual([{ restaurant_id: R1, windows: [W1], version: 1 }]);
      });

      it('an event without ownWindows (older Calendar) fills the own row from windows', async () => {
        await apply(availabilityEvent(1, [], [W1]));
        expect(await ownAvailability()).toEqual([{ user_id: ANA, windows: [W1], version: 1 }]);
      });

      it('an older (stale) event does not overwrite the own row', async () => {
        await apply(availabilityEvent(3, [], [W2], [W2]));
        expect(await apply(availabilityEvent(2, [], [W1], [W1]))).toBe('stale');
        expect(await ownAvailability()).toEqual([{ user_id: ANA, windows: [W2], version: 3 }]);
      });
    });
  });

  it('a malformed payload throws (the bus retries, nothing is recorded)', async () => {
    const bad = { ...availabilityEvent(1, [R1], [W1]), data: { userId: ANA, sharedWith: [R1], windows: [{ startAt: W1.endAt, endAt: W1.startAt }] } };
    await expect(apply(bad)).rejects.toThrow();
    expect((await t.query('SELECT count(*)::int AS n FROM processed_event')).rows[0]).toEqual({ n: 0 });
  });

  it('other event types are ignored', async () => {
    expect(await apply({ ...restaurantEvent(R1, 1), type: 'workforce.shift.assigned' })).toBe('ignored');
    expect(await restaurants()).toEqual([]);
  });
  it('payments: charge.failed holds the restaurant, a newer charge.succeeded releases it, a late failure is stale', async () => {
    const paymentId = randomUUID();
    const matchId = randomUUID();
    const pay = (type: 'payments.charge.failed' | 'payments.charge.succeeded', version: number): EventEnvelope => ({
      id: randomUUID(),
      type,
      schemaVersion: 1,
      occurredAt: NOW,
      tenantId: R1,
      aggregateId: paymentId,
      aggregateVersion: version,
      data: { matchId, restaurantId: R1, cents: 9000 },
    });
    const holds = async () => (await t.query('SELECT match_id FROM payment_hold WHERE restaurant_id = $1', [R1])).rows.length;
    expect(await apply(pay('payments.charge.failed', 2))).toBe('processed');
    expect(await holds()).toBe(1);
    expect(await apply(pay('payments.charge.succeeded', 4))).toBe('processed');
    expect(await holds()).toBe(0);
    expect(await apply(pay('payments.charge.failed', 3))).toBe('stale');
    expect(await holds()).toBe(0);
  });
});
