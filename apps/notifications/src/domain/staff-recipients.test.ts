// T1605 on real Postgres: the restaurant_owner read model holds active OWNER and MANAGER members, fed by
// core.membership.* through the bus. Time-off and swap requests go to owners and managers (never the requester);
// charge failures stay with owners. A role change arrives as a new activation, so the read model follows it.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { InMemoryBus } from '@mesero/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeChannel } from '../channels/channel';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../test/notifications-test-db';
import { handleEvent, type NotifyDeps } from './notify';

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const R = '00000000-0000-4000-8000-0000000000a1';
const OWNER = '00000000-0000-4000-8000-0000000000f1';
const MANAGER = '00000000-0000-4000-8000-0000000000f3';
const STAFF = '00000000-0000-4000-8000-0000000000e1';
const NOON = new Date('2027-03-06T16:00:00.000Z');
const START = '2027-03-10T12:00:00.000Z';
const END = '2027-03-11T12:00:00.000Z';

function envelope(type: string, aggregateId: string, version: number, data: unknown): EventEnvelope {
  return { id: randomUUID(), type, schemaVersion: 1, occurredAt: NOON.toISOString(), tenantId: R, aggregateId, aggregateVersion: version, data };
}

const membership = (
  membershipId: string,
  userId: string,
  role: 'OWNER' | 'MANAGER' | 'STAFF',
  type: 'core.membership.activated' | 'core.membership.ended',
  version = 1,
) => envelope(type, membershipId, version, { membershipId, userId, restaurantId: R, engagement: 'PERMANENT', displayName: 'Persona', role });

/** A time-off request as Workforce emits it; `staffUserId` is the requester. */
const timeOffRequested = (staffUserId: string) =>
  envelope('workforce.time_off.requested', randomUUID(), 1, {
    timeOffId: randomUUID(),
    restaurantId: R,
    staffId: randomUUID(),
    userId: staffUserId,
    startAt: START,
    endAt: END,
    status: 'PENDING',
  });

run('T1605 staff recipients: owners and managers, from core.membership events (real Postgres)', () => {
  let t: NotificationsTestDb;
  let push: FakeChannel;
  let deps: NotifyDeps;
  let bus: InMemoryBus;
  const M_OWNER = randomUUID();
  const M_MANAGER = randomUUID();
  const M_STAFF = randomUUID();

  beforeAll(async () => {
    t = await createNotificationsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.delivery.deleteMany();
    await t.prisma.restaurantOwner.deleteMany();
    await t.prisma.processedEvent.deleteMany();
    push = new FakeChannel('PUSH');
    for (const u of [OWNER, MANAGER, STAFF]) push.reachable.add(u);
    deps = { prisma: t.prisma, channels: { PUSH: push }, now: () => NOON };
    bus = new InMemoryBus();
    bus.subscribe('*', async (e) => {
      await handleEvent(deps, e);
    });
  });

  const activeRows = () => t.prisma.restaurantOwner.findMany({ where: { restaurantId: R, active: true }, orderBy: { userId: 'asc' } });
  const requestDeliveries = () => t.prisma.delivery.findMany({ where: { template: { startsWith: 'time_off.' } }, orderBy: { userId: 'asc' } });

  it('a manager is recorded with role MANAGER and welcomed like any member; the owner is not welcomed; staff are not recorded', async () => {
    await bus.publish(membership(M_OWNER, OWNER, 'OWNER', 'core.membership.activated'));
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.activated'));
    await bus.publish(membership(M_STAFF, STAFF, 'STAFF', 'core.membership.activated'));

    const rows = await activeRows();
    expect(rows.map((r) => [r.userId, r.role])).toEqual([
      [OWNER, 'OWNER'],
      [MANAGER, 'MANAGER'],
    ]);
    const welcomes = await t.prisma.delivery.findMany({ where: { template: 'membership.activated' } });
    expect(welcomes.map((d) => d.userId).sort()).toEqual([MANAGER, STAFF].sort());
  });

  it('time-off requests go to owners and managers, never to the requester', async () => {
    await bus.publish(membership(M_OWNER, OWNER, 'OWNER', 'core.membership.activated'));
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.activated'));
    await bus.publish(timeOffRequested(STAFF));
    expect((await requestDeliveries()).map((d) => d.userId)).toEqual([MANAGER, OWNER].sort());

    // A manager's own request: the manager is left out, the owner is told.
    await bus.publish(timeOffRequested(MANAGER));
    const forManager = (await requestDeliveries()).filter((d) => d.userId === MANAGER);
    expect(forManager).toHaveLength(1);
  });

  it('a removed manager (ended) is no longer told; a request from staff then reaches nobody', async () => {
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.activated'));
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.ended', 2));
    expect(await t.prisma.restaurantOwner.count({ where: { restaurantId: R, active: true } })).toBe(0);
    await bus.publish(timeOffRequested(STAFF));
    expect(await requestDeliveries()).toHaveLength(0);
  });

  it('a membership re-activated as staff stops being a manager (role change follows the new activation)', async () => {
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.activated'));
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.ended', 2));
    await bus.publish(membership(M_MANAGER, MANAGER, 'STAFF', 'core.membership.activated', 3));
    const row = await t.prisma.restaurantOwner.findUniqueOrThrow({ where: { membershipId: M_MANAGER } });
    expect(row).toMatchObject({ role: 'MANAGER', active: false });
    await bus.publish(timeOffRequested(STAFF));
    expect(await requestDeliveries()).toHaveLength(0);
  });

  it('charge failures still go to owners only', async () => {
    await bus.publish(membership(M_OWNER, OWNER, 'OWNER', 'core.membership.activated'));
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.activated'));
    await bus.publish(
      envelope('payments.charge.failed', randomUUID(), 2, { matchId: randomUUID(), restaurantId: R, cents: 1600, autoPaid: true }),
    );
    const rows = await t.prisma.delivery.findMany({ where: { template: 'payment.auto_charge_failed' } });
    expect(rows.map((r) => r.userId)).toEqual([OWNER]);
  });

  it('a redelivered request notice changes nothing', async () => {
    await bus.publish(membership(M_MANAGER, MANAGER, 'MANAGER', 'core.membership.activated'));
    const e = timeOffRequested(STAFF);
    await bus.publish(e);
    await bus.publish(e);
    expect(await requestDeliveries()).toHaveLength(1);
  });
});
