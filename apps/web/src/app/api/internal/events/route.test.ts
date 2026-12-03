// Both internal event routes fail closed.
import { describe, expect, it, vi } from 'vitest';

const cfg = vi.hoisted(() => ({
  CRON_SECRET: 'cron-test-secret' as string | undefined,
  APP_URL: 'https://core.test',
  EVENT_BUS: 'memory' as const,
  QSTASH_CURRENT_SIGNING_KEY: undefined as string | undefined,
  QSTASH_NEXT_SIGNING_KEY: undefined as string | undefined,
}));
const drained = vi.hoisted(() => vi.fn());
vi.mock('lib/env', () => ({ env: () => cfg }));
vi.mock('lib/db', () => ({ db: () => ({}) }));
vi.mock(import('@mesero/events'), async (orig) => ({
  ...(await orig()),
  drainOutbox: async () => {
    drained();
    return { ran: true, published: 0, failed: 0, deferred: 0 };
  },
}));

const ingest = await import('./route');
const drain = await import('../outbox/drain/route');

describe('/api/internal/events', () => {
  it('no signing keys configured → 401', async () => {
    const res = await ingest.POST(new Request('https://core.test/api/internal/events', { method: 'POST', body: '{}' }));
    expect(res.status).toBe(401);
  });
  it('keys configured but no/invalid signature → 401', async () => {
    cfg.QSTASH_CURRENT_SIGNING_KEY = 'sig_current';
    cfg.QSTASH_NEXT_SIGNING_KEY = 'sig_next';
    const res = await ingest.POST(
      new Request('https://core.test/api/internal/events', { method: 'POST', body: '{}', headers: { 'upstash-signature': 'bogus' } }),
    );
    expect(res.status).toBe(401);
  });
});

describe('/api/internal/outbox/drain', () => {
  const req = (auth?: string) => new Request('https://core.test/api/internal/outbox/drain', auth ? { headers: { authorization: auth } } : {});
  it.each([undefined, 'Bearer nope'])('rejects %s', async (auth) => {
    expect((await drain.GET(req(auth))).status).toBe(401);
    expect(drained).not.toHaveBeenCalled();
  });
  it('missing CRON_SECRET fails closed even with a header', async () => {
    cfg.CRON_SECRET = undefined;
    expect((await drain.GET(req('Bearer undefined'))).status).toBe(401);
    cfg.CRON_SECRET = 'cron-test-secret';
  });
  it('drains with the cron secret', async () => {
    expect((await drain.GET(req('Bearer cron-test-secret'))).status).toBe(200);
    expect(drained).toHaveBeenCalledOnce();
  });
});
