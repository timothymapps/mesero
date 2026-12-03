import { createHash } from 'node:crypto';
import { SignJWT, base64url } from 'jose';
import type { EventEnvelope } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import {
  BusPublishError,
  QStashBus,
  QStashSignatureError,
  eventsIngestRoute,
  outboxDrainRoute,
  verifyQStashSignature,
} from './index';

const event: EventEnvelope = {
  id: 'b3f1c1de-1111-4a4a-9c9c-000000000001',
  type: 'marketplace.rating.created',
  schemaVersion: 1,
  occurredAt: '2027-01-15T22:00:00.000Z',
  aggregateId: 'm1',
  aggregateVersion: 1,
  data: { matchId: 'm1', stars: 5 },
};

describe('QStashBus', () => {
  it('publishes to every routed destination with a per-consumer dedup id', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const bus = new QStashBus({
      token: 'test-token',
      baseUrl: 'https://qstash.test/',
      routes: {
        'marketplace.rating.created': [
          { name: 'notifications', url: 'https://n.test/api/internal/events' },
          { name: 'web', url: 'https://w.test/api/internal/events' },
        ],
      },
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init! });
        return new Response('{}', { status: 201 });
      },
    });
    await bus.publish(event);
    expect(calls.map((c) => c.url)).toEqual([
      'https://qstash.test/v2/publish/https://n.test/api/internal/events',
      'https://qstash.test/v2/publish/https://w.test/api/internal/events',
    ]);
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h['upstash-deduplication-id']).toBe(`${event.id}.notifications`);
    expect(h.authorization).toBe('Bearer test-token');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual(event);
  });

  it('is a no-op for unrouted types and throws on a non-2xx response', async () => {
    let n = 0;
    const bus = new QStashBus({
      token: 't',
      routes: { 'marketplace.rating.created': [{ name: 'x', url: 'https://x.test/e' }] },
      fetch: async () => {
        n++;
        return new Response('nope', { status: 500 });
      },
    });
    await bus.publish({ ...event, type: 'payments.payout.created' });
    expect(n).toBe(0);
    await expect(bus.publish(event)).rejects.toBeInstanceOf(BusPublishError);
  });
});

describe('verifyQStashSignature', () => {
  const current = 'sig_current_test_key';
  const next = 'sig_next_test_key';
  const url = 'https://n.test/api/internal/events';
  const body = JSON.stringify(event);
  const sign = (key: string, opts: { body?: string; sub?: string; exp?: string } = {}) =>
    new SignJWT({ body: base64url.encode(createHash('sha256').update(opts.body ?? body).digest()) })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer('Upstash')
      .setSubject(opts.sub ?? url)
      .setIssuedAt()
      .setNotBefore('0s')
      .setExpirationTime(opts.exp ?? '5m')
      .sign(new TextEncoder().encode(key));
  const verify = (signature: string | null, b = body) =>
    verifyQStashSignature({ signature, body: b, currentSigningKey: current, nextSigningKey: next, url });

  it('accepts the current and the next key', async () => {
    await expect(verify(await sign(current))).resolves.toBeUndefined();
    await expect(verify(await sign(next))).resolves.toBeUndefined();
  });
  it('rejects missing, wrong key, tampered body, wrong destination, expired', async () => {
    await expect(verify(null)).rejects.toBeInstanceOf(QStashSignatureError);
    await expect(verify(await sign('someone_else'))).rejects.toBeInstanceOf(QStashSignatureError);
    await expect(verify(await sign(current), body.replace('5', '1'))).rejects.toThrow('body hash mismatch');
    await expect(verify(await sign(current, { sub: 'https://evil.test/' }))).rejects.toThrow('wrong destination');
    await expect(verify(await sign(current, { exp: '-1h' }))).rejects.toBeInstanceOf(QStashSignatureError);
  });
});

describe('outboxDrainRoute', () => {
  const drain = async () => ({ ran: true, published: 3, failed: 0, deferred: 0 });
  const call = (secret: string | undefined, auth?: string) =>
    outboxDrainRoute({ cronSecret: () => secret, drain })(
      new Request('http://x/api/internal/outbox/drain', { headers: auth ? { authorization: auth } : {} }),
    );

  it('requires the cron secret and fails closed when unset', async () => {
    expect((await call('s3cret')).status).toBe(401);
    expect((await call('s3cret', 'Bearer wrong')).status).toBe(401);
    expect((await call(undefined, 'Bearer ')).status).toBe(401);
    expect((await call('', 'Bearer ')).status).toBe(401);
  });
  it('drains with the right secret', async () => {
    const res = await call('s3cret', 'Bearer s3cret');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ published: 3 });
  });
});

describe('eventsIngestRoute', () => {
  const route = (verifyOk = true) =>
    eventsIngestRoute({
      verify: async () => {
        if (!verifyOk) throw new Error('bad sig');
      },
      handle: async () => 'processed',
    });
  const post = (body: unknown, verifyOk = true) =>
    route(verifyOk)(new Request('http://x/api/internal/events', { method: 'POST', body: JSON.stringify(body) }));

  it('401 on a bad signature', async () => {
    expect((await post(event, false)).status).toBe(401);
  });
  it('200 processed for a valid event', async () => {
    expect(await (await post(event)).json()).toEqual({ result: 'processed' });
  });
  it('acknowledges unknown types without handling them', async () => {
    expect(await (await post({ ...event, type: 'future.thing.happened' })).json()).toEqual({ result: 'ignored' });
  });
  it('400 for an invalid payload', async () => {
    expect((await post({ ...event, data: { matchId: 'm1', stars: 9 } })).status).toBe(400);
  });
});
