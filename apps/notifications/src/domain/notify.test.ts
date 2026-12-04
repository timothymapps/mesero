// The notification pipeline on real Postgres, fed through the in-memory bus (T700): dedupe, one channel per
// message with fallback, quiet hours (urgent skips them), the phone event, and the sender's retry/fail rules.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { InMemoryBus } from '@mesero/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeChannel } from '../channels/channel';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../test/notifications-test-db';
import { handleEvent, LEASE_MS, MAX_ATTEMPTS, sendDue, type NotifyDeps } from './notify';

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const R = '00000000-0000-4000-8000-0000000000a1';
const W = '00000000-0000-4000-8000-0000000000e1';
const W2 = '00000000-0000-4000-8000-0000000000e2';
// 23:30 in Puerto Rico.
const LATE = new Date('2027-03-07T03:30:00.000Z');
const NOON = new Date('2027-03-06T16:00:00.000Z');

function shiftEvent(type: string, userId: string, aggregateId = randomUUID(), version = 1): EventEnvelope {
  return {
    id: randomUUID(),
    type,
    schemaVersion: 1,
    occurredAt: NOON.toISOString(),
    tenantId: R,
    aggregateId,
    aggregateVersion: version,
    data: {
      shiftId: aggregateId,
      restaurantId: R,
      staffId: randomUUID(),
      userId,
      startAt: '2027-03-08T22:00:00.000Z',
      endAt: '2027-03-09T03:00:00.000Z',
      positionId: randomUUID(),
      version,
    },
  };
}

run('notification pipeline (real Postgres)', () => {
  let t: NotificationsTestDb;
  let push: FakeChannel;
  let sms: FakeChannel;
  let now: Date;
  let deps: NotifyDeps;
  let bus: InMemoryBus;

  beforeAll(async () => {
    t = await createNotificationsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.delivery.deleteMany();
    await t.prisma.preference.deleteMany();
    await t.prisma.smsContact.deleteMany();
    await t.prisma.processedEvent.deleteMany();
    push = new FakeChannel('PUSH');
    sms = new FakeChannel('SMS');
    now = NOON;
    deps = { prisma: t.prisma, channels: { PUSH: push, SMS: sms }, now: () => now };
    bus = new InMemoryBus();
    bus.subscribe('*', async (e) => {
      await handleEvent(deps, e);
    });
  });

  const deliveries = () => t.prisma.delivery.findMany({ orderBy: { createdAt: 'asc' } });

  it('a reachable worker gets one PUSH delivery; the same event delivered twice still makes one', async () => {
    push.reachable.add(W);
    const e = shiftEvent('workforce.shift.assigned', W);
    await bus.publish(e);
    await bus.publish(e);
    const rows = await deliveries();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: W, channel: 'PUSH', status: 'PENDING', template: 'shift.assigned', eventId: e.id });
    expect(await handleEvent(deps, e)).toBe('duplicate');
  });

  it('exactly one channel: push when reachable, SMS as the fallback, SKIPPED when nobody can be reached', async () => {
    sms.reachable.add(W);
    push.reachable.add(W2);
    sms.reachable.add(W2);
    await bus.publish(shiftEvent('workforce.shift.assigned', W));
    await bus.publish(shiftEvent('workforce.shift.assigned', W2));
    await bus.publish(shiftEvent('workforce.shift.assigned', '00000000-0000-4000-8000-0000000000e3'));
    const rows = await deliveries();
    expect(rows.map((r) => [r.userId.slice(-2), r.channel, r.status])).toEqual([
      ['e1', 'SMS', 'PENDING'],
      ['e2', 'PUSH', 'PENDING'],
      ['e3', 'PUSH', 'SKIPPED'],
    ]);
    expect(rows[2]!.error).toBe('NO_CHANNEL');
  });

  it('a channel the user switched off is not used', async () => {
    push.reachable.add(W);
    sms.reachable.add(W);
    await t.prisma.preference.create({ data: { userId: W, channel: 'PUSH', enabled: false } });
    await bus.publish(shiftEvent('workforce.shift.assigned', W));
    expect((await deliveries())[0]).toMatchObject({ channel: 'SMS' });
  });

  it('quiet hours hold a normal message until the window ends; an urgent one goes now', async () => {
    push.reachable.add(W);
    await t.prisma.preference.create({ data: { userId: W, channel: 'PUSH', quietStart: 22 * 60, quietEnd: 7 * 60 } });
    now = LATE;
    await bus.publish(shiftEvent('workforce.shift.assigned', W));
    await bus.publish(shiftEvent('workforce.shift.cancelled', W));
    const [normal, urgent] = await deliveries();
    expect(normal!.sendAfter.toISOString()).toBe('2027-03-07T11:00:00.000Z');
    expect(urgent!.sendAfter.toISOString()).toBe(LATE.toISOString());

    const first = await sendDue(deps);
    expect(first).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(push.sent.map((s) => s.message.template)).toEqual(['shift.cancelled']);

    now = new Date('2027-03-07T11:00:00.000Z');
    expect(await sendDue(deps)).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(push.sent.map((s) => s.message.template)).toEqual(['shift.cancelled', 'shift.assigned']);
  });

  it('an older event for the same aggregate is stale and tells nobody', async () => {
    push.reachable.add(W);
    const id = randomUUID();
    await bus.publish(shiftEvent('workforce.shift.changed', W, id, 3));
    expect(await handleEvent(deps, shiftEvent('workforce.shift.assigned', W, id, 2))).toBe('stale');
    expect(await deliveries()).toHaveLength(1);
  });

  it('events that notify nobody are ignored and leave no rows', async () => {
    expect(
      await handleEvent(deps, { ...shiftEvent('marketplace.rating.created', W), data: { matchId: randomUUID(), stars: 4 } }),
    ).toBe('ignored');
    expect(await deliveries()).toEqual([]);
  });

  it('sender: retryable failures back off, then FAIL after the last attempt; a hard failure fails at once', async () => {
    push.reachable.add(W);
    await bus.publish(shiftEvent('workforce.shift.cancelled', W));
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      push.next.push({ ok: false, retryable: true, error: 'TIMEOUT' });
      expect(await sendDue(deps)).toEqual({ sent: 0, retried: 1, failed: 0 });
      const [row] = await deliveries();
      expect(row).toMatchObject({ status: 'PENDING', attempts: attempt, error: 'TIMEOUT' });
      expect(await sendDue(deps)).toEqual({ sent: 0, retried: 0, failed: 0 }); // not due yet
      now = new Date(row!.sendAfter.getTime());
    }
    push.next.push({ ok: false, retryable: true, error: 'TIMEOUT' });
    expect(await sendDue(deps)).toEqual({ sent: 0, retried: 0, failed: 1 });
    expect((await deliveries())[0]).toMatchObject({ status: 'FAILED', attempts: MAX_ATTEMPTS });

    await bus.publish(shiftEvent('workforce.shift.cancelled', W));
    push.next.push({ ok: false, retryable: false, error: 'GONE' });
    expect(await sendDue(deps)).toEqual({ sent: 0, retried: 0, failed: 1 });
  });

  it('a claimed delivery is leased: a second sender run during the send does not pick it up', async () => {
    push.reachable.add(W);
    await bus.publish(shiftEvent('workforce.shift.cancelled', W));
    // Simulate a crash after claiming: bump the lease the way sendDue does, without sending.
    await t.prisma.delivery.updateMany({ data: { attempts: 1, sendAfter: new Date(now.getTime() + LEASE_MS) } });
    expect(await sendDue(deps)).toEqual({ sent: 0, retried: 0, failed: 0 });
    now = new Date(now.getTime() + LEASE_MS);
    expect(await sendDue(deps)).toEqual({ sent: 1, retried: 0, failed: 0 });
  });

  it('phone_verified stores the SMS contact; a newer number replaces it and clears an old opt-out', async () => {
    const phone = (n: string, version: number): EventEnvelope => ({
      id: randomUUID(),
      type: 'core.user.phone_verified',
      schemaVersion: 1,
      occurredAt: NOON.toISOString(),
      aggregateId: W,
      aggregateVersion: version,
      data: { userId: W, phoneE164: n },
    });
    await bus.publish(phone('+17875550100', 1));
    await t.prisma.smsContact.update({ where: { userId: W }, data: { optedOut: true } });
    await bus.publish(phone('+17875550199', 2));
    expect(await t.prisma.smsContact.findUnique({ where: { userId: W } })).toMatchObject({
      phoneE164: '+17875550199',
      optedOut: false,
      version: 2,
    });
    expect(await handleEvent(deps, phone('+17875550100', 1))).toBe('stale');
    expect(await deliveries()).toEqual([]);
  });
});
