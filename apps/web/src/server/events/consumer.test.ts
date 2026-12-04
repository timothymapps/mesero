// T609 Core consumer on real Postgres: match.confirmed → one BOOKING grant expiring N days after the shift,
// core.contact_grant.created in the outbox; redelivery is a no-op; other marketplace events create nothing;
// a mismatched tenant is ignored; the grant lets the owner reveal the phone.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCoreTestDb, CORE_TEST_DB_URL, type CoreTestDb } from '../../test/core-test-db';
import { handleCoreEvent } from './consumer';

const run = CORE_TEST_DB_URL ? describe : describe.skip;

const R = 'rest-booking';
const W = '00000000-0000-4000-8000-0000000000e1';
const NOW = new Date('2027-03-01T12:00:00.000Z');

function event(type: string, data: Record<string, unknown>, over: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    id: randomUUID(),
    type,
    schemaVersion: 1,
    occurredAt: NOW.toISOString(),
    tenantId: R,
    aggregateId: data.matchId as string,
    aggregateVersion: 2,
    data,
    ...over,
  } as EventEnvelope;
}

run('Core consumer: marketplace.match.confirmed (real Postgres)', () => {
  let t: CoreTestDb;
  const opts = { grantAfterShiftDays: 2, now: () => NOW };

  beforeAll(async () => {
    t = await createCoreTestDb();
    await t.prisma.restaurant.create({ data: { id: R, name: 'La Placita', slug: R, townCode: 'SAN_JUAN' } });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.contactGrant.deleteMany();
    await t.prisma.outboxEvent.deleteMany();
  });

  const confirmed = (matchId = randomUUID(), extra: Record<string, unknown> = {}) =>
    event('marketplace.match.confirmed', { matchId, restaurantId: R, workerUserId: W, shiftId: randomUUID(), endAt: '2027-03-06T03:00:00.000Z', ...extra });

  it('creates one BOOKING grant expiring 2 days after the shift, with the created event; redelivery is a no-op', async () => {
    const e = confirmed();
    expect(await handleCoreEvent(t.prisma, e, opts)).toBe('processed');
    expect(await handleCoreEvent(t.prisma, e, opts)).toBe('duplicate');
    const grants = await t.prisma.contactGrant.findMany();
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ restaurantId: R, workerUserId: W, reason: 'BOOKING', sourceId: (e.data as { matchId: string }).matchId });
    expect(grants[0]!.expiresAt?.toISOString()).toBe('2027-03-08T03:00:00.000Z');
    const ev = await t.prisma.outboxEvent.findMany({ select: { type: true } });
    expect(ev).toEqual([{ type: 'core.contact_grant.created' }]);
  });

  it('only match.confirmed grants: created/failed/offer events are ignored', async () => {
    for (const type of ['marketplace.match.created', 'marketplace.match.failed', 'marketplace.offer.accepted']) {
      expect(await handleCoreEvent(t.prisma, event(type, { matchId: randomUUID(), restaurantId: R, workerUserId: W, shiftId: null }), opts)).toBe('ignored');
    }
    expect(await t.prisma.contactGrant.count()).toBe(0);
  });

  it('ignores a tenant/payload mismatch; skips a missing shift end or an unknown restaurant', async () => {
    expect(await handleCoreEvent(t.prisma, { ...confirmed(), tenantId: 'someone-else' }, opts)).toBe('ignored');
    await handleCoreEvent(t.prisma, confirmed(randomUUID(), { endAt: undefined }), opts);
    await handleCoreEvent(t.prisma, event('marketplace.match.confirmed', { matchId: randomUUID(), restaurantId: 'gone', workerUserId: W, shiftId: null, endAt: '2027-03-06T03:00:00.000Z' }, { tenantId: 'gone' }), opts);
    expect(await t.prisma.contactGrant.count()).toBe(0);
  });
});
