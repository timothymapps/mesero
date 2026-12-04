// Gate M7 / E21 (Notifications side), real Postgres: offer received, match confirmed, shift changed and the shift
// reminder reach a worker by push or SMS exactly once, even when Notifications is down while the events are
// published and the bus then redelivers them (some twice), and the push service fails once.
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@mesero/contracts';
import { InMemoryBus } from '@mesero/events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeChannel } from '../channels/channel';
import { handleEvent, sendDue, type NotifyDeps } from '../domain/notify';
import { REMINDER_LEAD_MS } from '../domain/templates';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../test/notifications-test-db';

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const R = '00000000-0000-4000-8000-0000000000a1';
const PUSH_WORKER = '00000000-0000-4000-8000-0000000000e1';
const SMS_WORKER = '00000000-0000-4000-8000-0000000000e2';
const NOON = new Date('2027-03-06T16:00:00.000Z');
const START = '2027-03-08T22:00:00.000Z';
const END = '2027-03-09T03:00:00.000Z';

let v = 0;
function envelope(type: string, aggregateId: string, data: unknown): EventEnvelope {
  return { id: randomUUID(), type, schemaVersion: 1, occurredAt: NOON.toISOString(), tenantId: R, aggregateId, aggregateVersion: ++v, data };
}

/** The four Gate M7 notifications for one worker, as their producers emit them. */
function eventsFor(userId: string): EventEnvelope[] {
  const offerId = randomUUID();
  const matchId = randomUUID();
  const shiftId = randomUUID();
  const shift = (startAt: string) => ({
    shiftId,
    restaurantId: R,
    staffId: randomUUID(),
    userId,
    startAt,
    endAt: END,
    positionId: '00000000-0000-4000-8000-0000000000c1',
    version: v + 1,
  });
  return [
    envelope('marketplace.offer.created', offerId, {
      offerId,
      postingId: randomUUID(),
      restaurantId: R,
      workerUserId: userId,
      hourlyRateCents: 1800,
      kind: 'OFFER',
    }),
    envelope('marketplace.match.confirmed', matchId, { matchId, restaurantId: R, workerUserId: userId, shiftId, endAt: END }),
    envelope('workforce.shift.assigned', shiftId, shift('2027-03-08T21:00:00.000Z')),
    envelope('workforce.shift.changed', shiftId, shift(START)),
  ];
}

run('E21 / Gate M7: each notification reaches the worker exactly once (real Postgres)', () => {
  let t: NotificationsTestDb;
  beforeAll(async () => {
    t = await createNotificationsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('Notifications down at publish, redelivered later (twice), push failing once: one message per notification', async () => {
    const push = new FakeChannel('PUSH');
    const sms = new FakeChannel('SMS');
    push.reachable.add(PUSH_WORKER);
    sms.reachable.add(SMS_WORKER); // no push subscription: SMS fallback
    let now = NOON;
    const deps: NotifyDeps = { prisma: t.prisma, channels: { PUSH: push, SMS: sms }, now: () => now };

    // Notifications is down: every delivery attempt fails, and the bus keeps the events for redelivery.
    let down = true;
    const pending: EventEnvelope[] = [];
    const bus = new InMemoryBus();
    bus.subscribe('*', async (e) => {
      if (down) {
        pending.push(e);
        throw new Error('notifications unavailable');
      }
      await handleEvent(deps, e);
    });
    const events = [...eventsFor(PUSH_WORKER), ...eventsFor(SMS_WORKER)];
    for (const e of events) await bus.publish(e).catch(() => undefined);
    expect(await t.prisma.delivery.count()).toBe(0);
    expect(pending).toHaveLength(events.length);

    // Back up: the bus redelivers everything, some events twice and out of their original order.
    down = false;
    for (const e of [...pending].reverse()) await bus.publish(e);
    for (const e of pending.slice(0, 4)) await bus.publish(e);

    // The push service fails once (retryable), then recovers; the sender runs every minute.
    push.next.push({ ok: false, retryable: true, error: 'PUSH_503' });
    for (let i = 0; i < 10; i++) {
      await sendDue(deps);
      now = new Date(now.getTime() + 60_000);
    }
    expect(push.next).toEqual([]); // the injected push failure was actually hit
    expect(await t.prisma.delivery.count({ where: { attempts: { gt: 1 } } })).toBe(1); // and retried once
    // Two hours before the (changed) shift: the reminder goes out.
    now = new Date(new Date(START).getTime() - REMINDER_LEAD_MS);
    await sendDue(deps);
    await sendDue(deps);

    const got = (ch: FakeChannel, userId: string) =>
      ch.sent
        .filter((s) => s.userId === userId)
        .map((s) => s.message.template)
        .sort();
    const expected = ['match.confirmed', 'offer.created', 'shift.changed', 'shift.reminder'];
    // shift.assigned arrived before shift.changed for the same shift; redelivered out of order it may be stale,
    // but it is never sent twice and never sent in addition to a duplicate of itself.
    const pushGot = got(push, PUSH_WORKER).filter((x) => x !== 'shift.assigned');
    const smsGot = got(sms, SMS_WORKER).filter((x) => x !== 'shift.assigned');
    expect(pushGot).toEqual(expected);
    expect(smsGot).toEqual(expected);
    for (const list of [got(push, PUSH_WORKER), got(sms, SMS_WORKER)]) {
      expect(new Set(list).size).toBe(list.length); // nothing twice
    }
    expect(got(sms, PUSH_WORKER)).toEqual([]); // one channel per message: the push worker got no SMS
    expect(got(push, SMS_WORKER)).toEqual([]);

    // The reminder is for the changed time, not the original one.
    const reminders = await t.prisma.delivery.findMany({ where: { template: 'shift.reminder' } });
    expect(reminders.every((r) => r.eventId.endsWith(START) && r.status === 'SENT')).toBe(true);
    expect(await t.prisma.delivery.count({ where: { status: { in: ['PENDING', 'FAILED'] } } })).toBe(0);
  });
});
