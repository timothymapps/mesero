// T700 routes: preferences (scope, self only, never the phone), the sender cron (fails closed), and a static
// check that no route touches the phone copy.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../test/http-fixtures';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../../test/notifications-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys, CRON_SECRET: 'cron-test-secret' }) }));
vi.mock('../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/db')>()),
  db: () => state.prisma,
}));

const prefs = await import('./v1/preferences/me/route');
const send = await import('./internal/deliveries/send/route');

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const W = '00000000-0000-4000-8000-0000000000e1';
const W2 = '00000000-0000-4000-8000-0000000000e2';
const PHONE = '+17875550123';

run('notifications routes (real Postgres)', () => {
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
    await t.prisma.preference.deleteMany();
    await t.prisma.smsContact.deleteMany();
    await t.prisma.delivery.deleteMany();
  });

  it('preferences: no token → 401, wrong scope → 403', async () => {
    expect((await prefs.GET(apiRequest('GET', '/preferences/me'), noParams())).status).toBe(401);
    await expectProblem(
      await prefs.GET(apiRequest('GET', '/preferences/me', { headers: await authFor(keys, W, ['profile:read']) }), noParams()),
      403,
      'FORBIDDEN',
    );
  });

  it('preferences: defaults, then PUT for the caller only; the phone number is never in the answer', async () => {
    await t.prisma.smsContact.create({ data: { userId: W, phoneE164: PHONE, optedOut: true } });
    const headers = await authFor(keys, W, ['notify:send']);
    const first = await prefs.GET(apiRequest('GET', '/preferences/me', { headers }), noParams());
    expect(first.status).toBe(200);
    const body = await first.text();
    expect(JSON.parse(body)).toEqual({ channels: { PUSH: true, SMS: true, EMAIL: true }, quietHours: null, smsOptedOut: true });
    expect(body).not.toContain(PHONE);
    expect(body).not.toContain('5550123');

    const put = await prefs.PUT(
      apiRequest('PUT', '/preferences/me', {
        headers,
        body: { channels: { PUSH: true, SMS: false, EMAIL: true }, quietHours: { startMinute: 1320, endMinute: 420 } },
      }),
      noParams(),
    );
    expect(put.status).toBe(200);
    const saved = await put.text();
    expect(JSON.parse(saved)).toMatchObject({ channels: { SMS: false }, quietHours: { startMinute: 1320, endMinute: 420 } });
    expect(saved).not.toContain(PHONE);

    // Someone else's preferences are untouched; the token's subject is the only user a call can change.
    const other = await prefs.GET(apiRequest('GET', '/preferences/me', { headers: await authFor(keys, W2, ['notify:send']) }), noParams());
    expect(await other.json()).toMatchObject({ channels: { SMS: true }, quietHours: null, smsOptedOut: false });
  });

  it('preferences: a malformed body is 400 and changes nothing', async () => {
    const headers = await authFor(keys, W, ['notify:send']);
    await expectProblem(
      await prefs.PUT(apiRequest('PUT', '/preferences/me', { headers, body: { channels: { PUSH: 'yes' }, quietHours: null } }), noParams()),
      400,
      'VALIDATION',
    );
    expect(await t.prisma.preference.count()).toBe(0);
  });

  it('sender cron fails closed without the secret and runs with it', async () => {
    const url = 'http://notifications.test/api/internal/deliveries/send';
    expect((await send.GET(new Request(url))).status).toBe(401);
    expect((await send.POST(new Request(url, { method: 'POST', headers: { authorization: 'Bearer nope' } }))).status).toBe(401);
    const ok = await send.POST(new Request(url, { method: 'POST', headers: { authorization: 'Bearer cron-test-secret' } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ sent: 0, retried: 0, failed: 0 });
  });
});

describe('the phone copy is unreachable from routes', () => {
  const appDir = fileURLToPath(new URL('./', import.meta.url));
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
    });

  it('no route file reads SmsContact or phoneE164', () => {
    const routes = files(appDir);
    expect(routes.length).toBeGreaterThan(3);
    for (const f of routes) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/phoneE164|phone_e164|smsContact|SmsContact/);
    }
  });

  it('the preferences module selects only the opt-out flag from SmsContact', () => {
    const src = readFileSync(fileURLToPath(new URL('../../domain/preferences.ts', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/phoneE164/);
    const reads = src.match(/smsContact\.\w+\([^;]*/g) ?? [];
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain('select: { optedOut: true }');
  });
});
