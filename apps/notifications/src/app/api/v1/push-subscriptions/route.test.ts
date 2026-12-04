// POST/DELETE /api/v1/push-subscriptions on real Postgres: auth, upsert, https only, caller-only delete, cap of 10.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../../../test/http-fixtures';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../../../../test/notifications-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/db')>()),
  db: () => state.prisma,
}));

const route = await import('./route');

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const W = '00000000-0000-4000-8000-0000000000b1';
const W2 = '00000000-0000-4000-8000-0000000000b2';
const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'p256-key', auth: 'auth-key' } });
const EP = 'https://fcm.googleapis.com/fcm/send/send/a';

run('push-subscriptions route (real Postgres)', () => {
  let t: NotificationsTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createNotificationsTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.pushSubscription.deleteMany();
  });

  it('no token → 401, wrong scope → 403', async () => {
    const body = sub(EP);
    expect((await route.POST(apiRequest('POST', '/push-subscriptions', { body }), noParams())).status).toBe(401);
    await expectProblem(
      await route.POST(apiRequest('POST', '/push-subscriptions', { headers: await authFor(keys, W, ['profile:read']), body }), noParams()),
      403,
      'FORBIDDEN',
    );
    await expectProblem(
      await route.DELETE(apiRequest('DELETE', '/push-subscriptions', { headers: await authFor(keys, W, ['profile:read']), body: { endpoint: EP } }), noParams()),
      403,
      'FORBIDDEN',
    );
    expect(await t.prisma.pushSubscription.count()).toBe(0);
  });

  it('POST → 204 and the row belongs to the token subject', async () => {
    const res = await route.POST(
      apiRequest('POST', '/push-subscriptions', { headers: await authFor(keys, W, ['notify:send']), body: sub(EP) }),
      noParams(),
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    const row = await t.prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: EP } });
    expect(row).toMatchObject({ userId: W, p256dh: 'p256-key', auth: 'auth-key' });
  });

  it('POST of an existing endpoint upserts: a second user re-registering moves it to the caller', async () => {
    await route.POST(apiRequest('POST', '/push-subscriptions', { headers: await authFor(keys, W, ['notify:send']), body: sub(EP) }), noParams());
    const moved = await route.POST(
      apiRequest('POST', '/push-subscriptions', {
        headers: await authFor(keys, W2, ['notify:send']),
        body: { endpoint: EP, keys: { p256dh: 'new-p256', auth: 'new-auth' } },
      }),
      noParams(),
    );
    expect(moved.status).toBe(204);
    expect(await t.prisma.pushSubscription.count({ where: { endpoint: EP } })).toBe(1);
    expect(await t.prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: EP } })).toMatchObject({
      userId: W2,
      p256dh: 'new-p256',
      auth: 'new-auth',
    });
  });

  it('only known push services are accepted: any other host would make this service POST to it', async () => {
    const headers = await authFor(keys, W, ['notify:send']);
    for (const ep of [
      'https://169.254.169.254/latest/meta-data',
      'https://internal.example.com/hook',
      'https://fcm.googleapis.com.evil.test/x',
      'https://fcm.googleapis.com:8443/fcm/send/x',
      'https://user:pw@fcm.googleapis.com/fcm/send/x',
    ]) {
      await expectProblem(await route.POST(apiRequest('POST', '/push-subscriptions', { headers, body: sub(ep) }), noParams()), 400, 'VALIDATION');
    }
    for (const ep of ['https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/abc', 'https://wns2-par02p.notify.windows.com/w/?token=x']) {
      expect((await route.POST(apiRequest('POST', '/push-subscriptions', { headers, body: sub(ep) }), noParams())).status).toBe(204);
    }
    expect(await t.prisma.pushSubscription.count()).toBe(3);
  });

  it('a non-https endpoint is rejected with VALIDATION and nothing is stored', async () => {
    await expectProblem(
      await route.POST(
        apiRequest('POST', '/push-subscriptions', {
          headers: await authFor(keys, W, ['notify:send']),
          body: sub('http://fcm.googleapis.com/fcm/send/send/plain'),
        }),
        noParams(),
      ),
      400,
      'VALIDATION',
    );
    expect(await t.prisma.pushSubscription.count()).toBe(0);
  });

  it('DELETE removes only the caller\'s row with that endpoint, and is 204 either way', async () => {
    const headersW = await authFor(keys, W, ['notify:send']);
    await route.POST(apiRequest('POST', '/push-subscriptions', { headers: headersW, body: sub(EP) }), noParams());

    const other = await route.DELETE(
      apiRequest('DELETE', '/push-subscriptions', { headers: await authFor(keys, W2, ['notify:send']), body: { endpoint: EP } }),
      noParams(),
    );
    expect(other.status).toBe(204);
    expect(await t.prisma.pushSubscription.count({ where: { endpoint: EP } })).toBe(1);

    const own = await route.DELETE(apiRequest('DELETE', '/push-subscriptions', { headers: headersW, body: { endpoint: EP } }), noParams());
    expect(own.status).toBe(204);
    expect(await t.prisma.pushSubscription.count()).toBe(0);

    const missing = await route.DELETE(apiRequest('DELETE', '/push-subscriptions', { headers: headersW, body: { endpoint: EP } }), noParams());
    expect(missing.status).toBe(204);
  });

  it('keeps at most 10 per user: the 11th registration drops the oldest', async () => {
    const headers = await authFor(keys, W, ['notify:send']);
    for (let i = 0; i < 10; i++) {
      const res = await route.POST(apiRequest('POST', '/push-subscriptions', { headers, body: sub(`https://fcm.googleapis.com/fcm/send/send/${i}`) }), noParams());
      expect(res.status).toBe(204);
    }
    expect(await t.prisma.pushSubscription.count({ where: { userId: W } })).toBe(10);
    // Pin the order: rows written within one millisecond would tie on createdAt.
    for (let i = 0; i < 10; i++) {
      await t.prisma.pushSubscription.updateMany({
        where: { endpoint: `https://fcm.googleapis.com/fcm/send/send/${i}` },
        data: { createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)) },
      });
    }

    const eleventh = await route.POST(apiRequest('POST', '/push-subscriptions', { headers, body: sub('https://fcm.googleapis.com/fcm/send/send/10') }), noParams());
    expect(eleventh.status).toBe(204);

    const endpoints = (await t.prisma.pushSubscription.findMany({ where: { userId: W }, select: { endpoint: true } })).map((r) => r.endpoint);
    expect(endpoints).toHaveLength(10);
    expect(endpoints).not.toContain('https://fcm.googleapis.com/fcm/send/send/0');
    expect(endpoints).toContain('https://fcm.googleapis.com/fcm/send/send/10');
  });
});
