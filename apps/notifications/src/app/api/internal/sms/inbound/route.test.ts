// The inbound SMS route (T702): the HTTP contract (empty TwiML, status codes) on real Postgres. The number never
// appears in the response.
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../../../../../test/notifications-test-db';

const state = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
  prisma: undefined as unknown,
}));
vi.mock('../../../../../lib/env', () => ({ env: () => state.env }));
vi.mock('../../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/db')>()),
  db: () => state.prisma,
}));

const route = await import('./route');

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const U = '00000000-0000-4000-8000-0000000000f1';
const PHONE = '+17875550123';
const TOKEN = 'twilio-test-token';
const URL_SIGNED = 'https://app.mesero.test/api/internal/sms/inbound';

function post(form: Record<string, string>, signature?: string): Request {
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  if (signature !== undefined) headers['x-twilio-signature'] = signature;
  return new Request(URL_SIGNED, { method: 'POST', headers, body: new URLSearchParams(form).toString() });
}

function sign(form: Record<string, string>): string {
  const data = URL_SIGNED + Object.keys(form).sort().map((k) => k + form[k]).join('');
  return createHmac('sha1', TOKEN).update(data).digest('base64');
}

run('POST /api/internal/sms/inbound (real Postgres)', () => {
  let t: NotificationsTestDb;

  beforeAll(async () => {
    t = await createNotificationsTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    state.env = { SMS_PROVIDER: 'twilio', TWILIO_AUTH_TOKEN: TOKEN, APP_URL: 'https://app.mesero.test' };
    await t.prisma.smsContact.deleteMany();
    await t.prisma.smsContact.create({ data: { userId: U, phoneE164: PHONE } });
  });

  it('a signed STOP answers empty TwiML as text/xml and opts out; the number is not in the answer', async () => {
    const form = { From: PHONE, Body: 'stop' };
    const res = await route.POST(post(form, sign(form)));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/xml');
    const body = await res.text();
    expect(body).toBe('<Response/>');
    expect(body).not.toContain(PHONE);
    expect((await t.prisma.smsContact.findUnique({ where: { userId: U } }))?.optedOut).toBe(true);
  });

  it('a signed START opts back in', async () => {
    await t.prisma.smsContact.update({ where: { userId: U }, data: { optedOut: true } });
    const form = { From: PHONE, Body: 'START' };
    expect((await route.POST(post(form, sign(form)))).status).toBe(200);
    expect((await t.prisma.smsContact.findUnique({ where: { userId: U } }))?.optedOut).toBe(false);
  });

  it('a bad signature or a missing header is 401 with no body and no change', async () => {
    const form = { From: PHONE, Body: 'STOP' };
    const bad = await route.POST(post(form, 'not-the-signature'));
    expect(bad.status).toBe(401);
    expect(await bad.text()).toBe('');
    expect((await route.POST(post(form))).status).toBe(401);
    expect((await t.prisma.smsContact.findUnique({ where: { userId: U } }))?.optedOut).toBe(false);
  });

  it('the console provider has no webhook: 404', async () => {
    state.env = { ...state.env, SMS_PROVIDER: 'console' };
    const form = { From: PHONE, Body: 'STOP' };
    expect((await route.POST(post(form, sign(form)))).status).toBe(404);
  });

  it('an unknown number gets the same empty TwiML as a known one', async () => {
    const form = { From: '+17875559999', Body: 'STOP' };
    const res = await route.POST(post(form, sign(form)));
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toBe('<Response/>');
    expect(body).not.toContain('7875559999');
  });
});
