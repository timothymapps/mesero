// Membership consumer (T304) on real Postgres: StaffRef upserts through consumeOnce, duplicates and out-of-order events.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../test/workforce-test-db';
import { handleEvent } from './consumer';

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const USER = '00000000-0000-4000-8000-0000000000e1';
const MEMBERSHIP = '00000000-0000-4000-8000-0000000000b1';

const envelope = (
  type: string,
  version: number,
  data: Record<string, unknown> = { membershipId: MEMBERSHIP, userId: USER, restaurantId: R, engagement: 'PERMANENT', displayName: 'Ana Ruiz' },
  id: string = randomUUID(),
): EventEnvelope => ({
  id,
  type,
  schemaVersion: 1,
  occurredAt: '2027-01-01T00:00:00.000Z',
  tenantId: R,
  aggregateId: MEMBERSHIP,
  aggregateVersion: version,
  data,
});

run('membership consumer (real Postgres)', () => {
  let t: WorkforceTestDb;

  beforeAll(async () => {
    t = await createWorkforceTestDb();
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.query('DELETE FROM processed_event; DELETE FROM staff_ref; DELETE FROM outbox_event');
  });

  const status = async () =>
    (await t.query('SELECT status, display_name, user_id, restaurant_id FROM staff_ref WHERE membership_id = $1', [MEMBERSHIP])).rows[0];

  it('activated creates an ACTIVE StaffRef; the same event id again is a duplicate', async () => {
    const ev = envelope('core.membership.activated', 1);
    expect(await handleEvent(t.prisma, ev)).toBe('processed');
    expect(await status()).toMatchObject({ status: 'ACTIVE', display_name: 'Ana Ruiz', user_id: USER, restaurant_id: R });
    expect(await handleEvent(t.prisma, ev)).toBe('duplicate');
  });

  it('ended (v2) sets ENDED; a late activated v1 with a new id is stale and changes nothing', async () => {
    await handleEvent(t.prisma, envelope('core.membership.activated', 1));
    expect(await handleEvent(t.prisma, envelope('core.membership.ended', 2))).toBe('processed');
    expect(await status()).toMatchObject({ status: 'ENDED' });
    expect(await handleEvent(t.prisma, envelope('core.membership.activated', 1))).toBe('stale');
    expect(await status()).toMatchObject({ status: 'ENDED' });
  });

  it('ended arriving before activated (v2 then v1) ends as ENDED', async () => {
    expect(await handleEvent(t.prisma, envelope('core.membership.ended', 2))).toBe('processed');
    expect(await handleEvent(t.prisma, envelope('core.membership.activated', 1))).toBe('stale');
    expect(await status()).toMatchObject({ status: 'ENDED' });
  });

  it('T1106 an OWNER membership is announced for Notifications but never becomes a StaffRef', async () => {
    const owner = { membershipId: MEMBERSHIP, userId: USER, restaurantId: R, engagement: 'PERMANENT', displayName: 'Ana Ruiz', role: 'OWNER' };
    expect(await handleEvent(t.prisma, envelope('core.membership.activated', 1, owner))).toBe('ignored');
    expect(await status()).toBeUndefined();
  });

  it('an unrelated event type is ignored', async () => {
    expect(await handleEvent(t.prisma, envelope('workforce.shift.changed', 1, { anything: true }))).toBe('ignored');
    expect(await status()).toBeUndefined();
  });

  it('rejects a membership payload that violates the contract', async () => {
    await expect(handleEvent(t.prisma, envelope('core.membership.activated', 1, { membershipId: MEMBERSHIP }))).rejects.toThrow();
    expect(await status()).toBeUndefined();
  });
});
