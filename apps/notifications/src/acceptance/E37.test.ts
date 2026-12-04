// Matrix row E37 (T1106), real Postgres: when an automatic charge fails, the restaurant's owners (and only they) are
// told, with a link to Pagos. Owner membership events maintain the owner list; a redelivered event sends nothing twice;
// a deactivated owner is no longer told.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { InMemoryBus } from '@mesero/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeChannel } from '../channels/channel';
import { handleEvent, type NotifyDeps } from '../domain/notify';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../test/notifications-test-db';

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const R = '00000000-0000-4000-8000-0000000000a1';
const OWNER = '00000000-0000-4000-8000-0000000000f1';
const CO_OWNER = '00000000-0000-4000-8000-0000000000f2';
const WORKER = '00000000-0000-4000-8000-0000000000e1';
const NOON = new Date('2026-12-04T16:00:00.000Z');
const SHIFT_END = '2026-12-05T03:00:00.000Z';

function envelope(type: string, aggregateId: string, version: number, data: unknown): EventEnvelope {
  return { id: randomUUID(), type, schemaVersion: 1, occurredAt: NOON.toISOString(), tenantId: R, aggregateId, aggregateVersion: version, data };
}

/** The owner's membership as Core announces it (OWNER memberships carry role). */
const ownerMembership = (membershipId: string, userId: string, type: 'core.membership.activated' | 'core.membership.ended', version = 1) =>
  envelope(type, membershipId, version, { membershipId, userId, restaurantId: R, engagement: 'PERMANENT', displayName: 'Dueña', role: 'OWNER' });

/** A failed automatic charge as Payments emits it. */
const autoFailed = () =>
  envelope('payments.charge.failed', randomUUID(), 2, { matchId: randomUUID(), restaurantId: R, cents: 1600, autoPaid: true, shiftEndAt: SHIFT_END });

run('E37 an automatic charge fails: the owner is told (real Postgres)', () => {
  let t: NotificationsTestDb;
  let push: FakeChannel;
  let deps: NotifyDeps;
  let bus: InMemoryBus;
  const M1 = randomUUID();
  const M2 = randomUUID();

  beforeAll(async () => {
    t = await createNotificationsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.delivery.deleteMany();
    await t.prisma.preference.deleteMany();
    await t.prisma.restaurantOwner.deleteMany();
    await t.prisma.processedEvent.deleteMany();
    push = new FakeChannel('PUSH');
    push.reachable.add(OWNER);
    push.reachable.add(CO_OWNER);
    push.reachable.add(WORKER);
    deps = { prisma: t.prisma, channels: { PUSH: push }, now: () => NOON };
    bus = new InMemoryBus();
    bus.subscribe('*', async (e) => {
      await handleEvent(deps, e);
    });
  });

  const charges = () => t.prisma.delivery.findMany({ where: { template: { startsWith: 'payment.' } }, orderBy: { userId: 'asc' } });

  it('E37 an automatic charge fails: every active owner gets one push with the link to Pagos; the worker and a former owner get nothing', async () => {
    await bus.publish(ownerMembership(M1, OWNER, 'core.membership.activated'));
    await bus.publish(ownerMembership(M2, CO_OWNER, 'core.membership.activated'));
    // The owner's activation is recorded, not welcomed: no delivery for it.
    expect(await t.prisma.delivery.count()).toBe(0);
    expect(await t.prisma.restaurantOwner.count({ where: { restaurantId: R, active: true } })).toBe(2);

    const e = autoFailed();
    await bus.publish(e);
    const rows = await charges();
    expect(rows.map((r) => r.userId).sort()).toEqual([OWNER, CO_OWNER].sort());
    for (const r of rows) {
      expect(r).toMatchObject({
        template: 'payment.auto_charge_failed',
        channel: 'PUSH',
        status: 'PENDING',
        url: `/payments/${R}`,
        body: 'No pudimos cobrar el pago automático de $16.00 (turno del viernes, 4 de diciembre). Revisa tu tarjeta en Pagos.',
      });
    }

    // A redelivery of the same event (same id) changes nothing.
    await bus.publish(e);
    expect(await charges()).toHaveLength(2);
  });

  it('E37 a former owner is no longer told; a worker membership never reaches the owner list', async () => {
    await bus.publish(ownerMembership(M1, OWNER, 'core.membership.activated'));
    await bus.publish(ownerMembership(M1, OWNER, 'core.membership.ended', 2));
    await bus.publish(envelope('core.membership.activated', randomUUID(), 1, {
      membershipId: randomUUID(),
      userId: WORKER,
      restaurantId: R,
      engagement: 'GIG',
      displayName: 'Ana',
    }));
    expect(await t.prisma.restaurantOwner.count({ where: { restaurantId: R, active: true } })).toBe(0);

    await bus.publish(autoFailed());
    expect(await charges()).toHaveLength(0);
  });
});
