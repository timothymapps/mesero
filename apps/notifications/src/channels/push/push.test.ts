// WebPushChannel with a fake sender and a real Postgres (rows are real; nothing reaches a push service).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../../test/notifications-test-db';
import type { Message } from '../../domain/templates';
import { WebPushChannel, type PushSender, type PushTarget } from './push';

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const U = '00000000-0000-4000-8000-0000000000a1';
const U2 = '00000000-0000-4000-8000-0000000000a2';
const EP1 = 'https://push.example.test/send/secret-one';
const EP2 = 'https://push.example.test/send/secret-two';

const message: Message = {
  template: 'shift.assigned',
  title: 'Tienes un turno nuevo',
  body: 'Turno: sáb, 6 mar, 6:00 p. m.',
  url: '/me/shifts',
  urgent: false,
};

/** A sender that answers per endpoint; records every call. */
function fakeSender(answers: Record<string, number | Error>): PushSender & { calls: { sub: PushTarget; payload: string }[] } {
  const calls: { sub: PushTarget; payload: string }[] = [];
  return {
    calls,
    async send(sub, payload) {
      calls.push({ sub, payload });
      const a = answers[sub.endpoint] ?? 201;
      if (a instanceof Error) throw a;
      return { statusCode: a };
    },
  };
}

run('WebPushChannel (real Postgres, fake sender)', () => {
  let t: NotificationsTestDb;

  beforeAll(async () => {
    t = await createNotificationsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.pushSubscription.deleteMany();
  });

  const addSub = (userId: string, endpoint: string) =>
    t.prisma.pushSubscription.create({ data: { userId, endpoint, p256dh: 'p256-key', auth: 'auth-key' } });

  it('is available only when the user has a subscription', async () => {
    const channel = new WebPushChannel({ prisma: t.prisma, sender: fakeSender({}) });
    expect(await channel.available(U)).toBe(false);
    await addSub(U, EP1);
    expect(await channel.available(U)).toBe(true);
    expect(await channel.available(U2)).toBe(false);
  });

  it('sends only the title, body and url to every subscription of the user, with no ids', async () => {
    await addSub(U, EP1);
    await addSub(U, EP2);
    await addSub(U2, 'https://push.example.test/send/other');
    const sender = fakeSender({});
    const channel = new WebPushChannel({ prisma: t.prisma, sender });

    expect(await channel.send(U, message)).toEqual({ ok: true });
    expect(sender.calls.map((c) => c.sub.endpoint).sort()).toEqual([EP1, EP2].sort());
    for (const c of sender.calls) {
      expect(JSON.parse(c.payload)).toEqual({ title: message.title, body: message.body, url: '/me/shifts' });
      expect(c.sub.keys).toEqual({ p256dh: 'p256-key', auth: 'auth-key' });
    }
    for (const c of sender.calls) expect(c.payload).not.toMatch(/userId|template|eventId|"id"/);
  });

  it('a 410 removes that subscription row and the send still succeeds through the others', async () => {
    await addSub(U, EP1);
    await addSub(U, EP2);
    const channel = new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: 410 }) });

    expect(await channel.send(U, message)).toEqual({ ok: true });
    const left = await t.prisma.pushSubscription.findMany({ where: { userId: U } });
    expect(left.map((s) => s.endpoint)).toEqual([EP2]);
  });

  it('404 on every subscription: not retryable, error NO_SUBSCRIPTION, and the rows are gone', async () => {
    await addSub(U, EP1);
    await addSub(U, EP2);
    const channel = new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: 404, [EP2]: 410 }) });

    expect(await channel.send(U, message)).toEqual({ ok: false, retryable: false, error: 'NO_SUBSCRIPTION' });
    expect(await t.prisma.pushSubscription.count({ where: { userId: U } })).toBe(0);
  });

  it('no subscription at all: not retryable, NO_SUBSCRIPTION', async () => {
    const channel = new WebPushChannel({ prisma: t.prisma, sender: fakeSender({}) });
    expect(await channel.send(U, message)).toEqual({ ok: false, retryable: false, error: 'NO_SUBSCRIPTION' });
  });

  it('429 and 5xx are retryable', async () => {
    await addSub(U, EP1);
    const r429 = await new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: 429 }) }).send(U, message);
    expect(r429).toMatchObject({ ok: false, retryable: true });
    const r503 = await new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: 503 }) }).send(U, message);
    expect(r503).toMatchObject({ ok: false, retryable: true });
    expect(await t.prisma.pushSubscription.count({ where: { userId: U } })).toBe(1);
  });

  it('a network failure is retryable', async () => {
    await addSub(U, EP1);
    const channel = new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: new TypeError('fetch failed') }) });
    expect(await channel.send(U, message)).toEqual({ ok: false, retryable: true, error: 'PUSH_NETWORK:TypeError' });
  });

  it('other 4xx (e.g. 400, 413) are not retryable', async () => {
    await addSub(U, EP1);
    const channel = new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: 400 }) });
    expect(await channel.send(U, message)).toEqual({ ok: false, retryable: false, error: 'PUSH_REJECTED' });
  });

  it('a retryable failure on one subscription still counts as success when another delivers', async () => {
    await addSub(U, EP1);
    await addSub(U, EP2);
    const channel = new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: 500 }) });
    expect(await channel.send(U, message)).toEqual({ ok: true });
  });

  it('no error string ever contains an endpoint', async () => {
    await addSub(U, EP1);
    const errors: string[] = [];
    for (const answer of [429, 500, 400, new Error(`boom at ${EP1}`), 404] as const) {
      const r = await new WebPushChannel({ prisma: t.prisma, sender: fakeSender({ [EP1]: answer }) }).send(U, message);
      if (!r.ok) errors.push(r.error);
      if (answer === 404) await addSub(U, EP1); // restore the row the 404 removed
    }
    expect(errors.length).toBeGreaterThan(0);
    for (const e of errors) expect(e).not.toContain('push.example.test');
  });
});
