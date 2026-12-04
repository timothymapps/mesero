// Test-only fixtures for ratings, blocks and reports (real Postgres via createMarketplaceTestDb). Raw SQL on purpose:
// the rows are set up directly, without the offer flow (and without a Workforce fake).
import { randomUUID } from 'node:crypto';
import type { MarketplaceTestDb } from '../../test/marketplace-test-db';

export const R = '00000000-0000-4000-8000-0000000000a1';
export const R2 = '00000000-0000-4000-8000-0000000000a2';
export const OWNER = '00000000-0000-4000-8000-0000000000d1';
export const W1 = '00000000-0000-4000-8000-0000000000e1';
export const W2 = '00000000-0000-4000-8000-0000000000e2';
export const STRANGER = '00000000-0000-4000-8000-0000000000f9';
export const NOW = new Date('2027-03-01T12:00:00.000Z');

/** Clears every table these tests touch and seeds two restaurants and two discoverable workers. */
export async function resetMarketplace(t: MarketplaceTestDb): Promise<void> {
  await t.query(
    `DELETE FROM rating; DELETE FROM report; DELETE FROM block; DELETE FROM match; DELETE FROM offer; DELETE FROM posting;
     DELETE FROM restaurant_public; DELETE FROM worker_profile; DELETE FROM outbox_event; DELETE FROM rate_limit_bucket`,
  );
  for (const [id, slug] of [
    [R, 'la-placita'],
    [R2, 'el-morro'],
  ] as const) {
    await t.query(
      `INSERT INTO restaurant_public (restaurant_id, name, slug, town_code, tip_policy, is_listed, version, updated_at)
       VALUES ($1, $2, $3, 'SAN_JUAN', 'POOLED', true, 1, now())`,
      [id, `Restaurante ${slug}`, slug],
    );
  }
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
}

export async function seedPosting(t: MarketplaceTestDb, restaurantId = R): Promise<string> {
  const id = randomUUID();
  await t.query(
    `INSERT INTO posting (id, restaurant_id, shift_id, position_code, start_at, end_at, hourly_rate_cents, tip_policy)
     VALUES ($1, $2, $3, 'SERVER', '2027-03-05T22:00:00Z', '2027-03-06T03:00:00Z', 1500, 'POOLED')`,
    [id, restaurantId, randomUUID()],
  );
  return id;
}

export async function seedOffer(
  t: MarketplaceTestDb,
  o: { postingId: string; workerUserId: string; restaurantId?: string; status?: string; kind?: 'OFFER' | 'APPLICATION' },
): Promise<string> {
  const id = randomUUID();
  await t.query(
    `INSERT INTO offer (id, posting_id, kind, restaurant_id, worker_user_id, status, hourly_rate_cents, tip_policy, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1500, 'POOLED', '2027-03-02T12:00:00Z')`,
    [id, o.postingId, o.kind ?? 'OFFER', o.restaurantId ?? R, o.workerUserId, o.status ?? 'OFFERED'],
  );
  return id;
}

/** A match (with its offer and posting) in the given status, between `workerUserId` and `restaurantId`. */
export async function seedMatch(
  t: MarketplaceTestDb,
  o: { status?: string; workerUserId?: string; restaurantId?: string } = {},
): Promise<{ matchId: string; offerId: string; postingId: string }> {
  const restaurantId = o.restaurantId ?? R;
  const workerUserId = o.workerUserId ?? W1;
  const postingId = await seedPosting(t, restaurantId);
  const offerId = await seedOffer(t, { postingId, workerUserId, restaurantId, status: 'ACCEPTED_BY_WORKER' });
  const matchId = randomUUID();
  // The CHECKs need confirmed_at for CONFIRMED/COMPLETED/PAID and completed_at for COMPLETED/PAID.
  const status = o.status ?? 'COMPLETED';
  const confirmed = status !== 'RESERVING' && status !== 'FAILED' && status !== 'CANCELLED';
  const completed = status === 'COMPLETED' || status === 'PAID';
  await t.query(
    `INSERT INTO match (id, offer_id, restaurant_id, worker_user_id, shift_id, status, confirmed_at, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      matchId,
      offerId,
      restaurantId,
      workerUserId,
      randomUUID(),
      status,
      confirmed ? NOW : null,
      completed ? NOW : null,
    ],
  );
  return { matchId, offerId, postingId };
}
