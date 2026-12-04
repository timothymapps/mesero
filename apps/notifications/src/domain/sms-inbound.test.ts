// Twilio inbound STOP/START on real Postgres (T702): signature verification, the keyword rules, the response
// contract, and that no number leaks into an answer or a log.
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotificationsTestDb, NOTIFICATIONS_TEST_DB_URL, type NotificationsTestDb } from '../test/notifications-test-db';
import { handleSmsInbound, inboundUrl, twilioSignature, verifyTwilioSignature } from './sms-inbound';

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const U = '00000000-0000-4000-8000-0000000000f1';
const PHONE = '+17875550123';
const APP = 'https://app.mesero.test/';
const TOKEN = 'twilio-test-token';
const URL_SIGNED = 'https://app.mesero.test/api/internal/sms/inbound';

/** Independent reference for Twilio's algorithm: URL, then sorted name+value pairs. */
function referenceSignature(token: string, url: string, form: Record<string, string>): string {
  const data = url + Object.keys(form).sort().map((k) => k + form[k]).join('');
  return createHmac('sha1', token).update(data).digest('base64');
}

function formBody(form: Record<string, string>): string {
  return new URLSearchParams(form).toString();
}

run('handleSmsInbound (real Postgres)', () => {
  let t: NotificationsTestDb;
  const deps = () => ({ prisma: t.prisma, provider: 'twilio' as const, authToken: TOKEN, appUrl: APP });

  beforeAll(async () => {
    t = await createNotificationsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.smsContact.deleteMany();
    await t.prisma.smsContact.create({ data: { userId: U, phoneE164: PHONE } });
  });

  const optedOut = async () => (await t.prisma.smsContact.findUnique({ where: { userId: U } }))?.optedOut;

  const signed = (form: Record<string, string>) => {
    const body = formBody(form);
    return { body, signature: referenceSignature(TOKEN, URL_SIGNED, form) };
  };

  it('signs the full configured URL with sorted params (matches the reference algorithm)', () => {
    const form = { From: PHONE, Body: 'STOP', To: '+17875550000', AccountSid: 'AC1' };
    const params = new URLSearchParams(formBody(form));
    expect(inboundUrl(APP)).toBe(URL_SIGNED);
    expect(twilioSignature(TOKEN, URL_SIGNED, params)).toBe(referenceSignature(TOKEN, URL_SIGNED, form));
    expect(verifyTwilioSignature(TOKEN, URL_SIGNED, params, referenceSignature(TOKEN, URL_SIGNED, form))).toBe(true);
    expect(verifyTwilioSignature(TOKEN, URL_SIGNED, params, null)).toBe(false);
    expect(verifyTwilioSignature(TOKEN, URL_SIGNED, params, 'short')).toBe(false);
    expect(verifyTwilioSignature('other-token', URL_SIGNED, params, referenceSignature(TOKEN, URL_SIGNED, form))).toBe(false);
  });

  it('STOP with a valid signature opts the number out; START opts it back in', async () => {
    const stop = signed({ From: PHONE, Body: 'STOP' });
    expect(await handleSmsInbound(deps(), { signature: stop.signature, body: stop.body })).toEqual({ status: 200 });
    expect(await optedOut()).toBe(true);

    const start = signed({ From: PHONE, Body: 'START' });
    expect(await handleSmsInbound(deps(), { signature: start.signature, body: start.body })).toEqual({ status: 200 });
    expect(await optedOut()).toBe(false);
  });

  it('keywords are case-insensitive and trimmed, in both languages', async () => {
    const words: [string, boolean][] = [
      ['  stop ', true],
      ['StopAll', true],
      ['unsubscribe', true],
      ['cancel', true],
      ['END', true],
      ['quit', true],
      ['parar', true],
      ['unstop', false],
      ['Yes', false],
      ['inIciar', false],
    ];
    for (const [word, expected] of words) {
      const f = signed({ From: PHONE, Body: word });
      await handleSmsInbound(deps(), { signature: f.signature, body: f.body });
      expect(await optedOut(), word).toBe(expected);
    }
  });

  it('other text changes nothing', async () => {
    const f = signed({ From: PHONE, Body: 'gracias por el turno' });
    await handleSmsInbound(deps(), { signature: f.signature, body: f.body });
    expect(await optedOut()).toBe(false);
  });

  it('a bad or missing signature is 401 and changes nothing', async () => {
    const f = signed({ From: PHONE, Body: 'STOP' });
    expect(await handleSmsInbound(deps(), { signature: 'AAAA', body: f.body })).toEqual({ status: 401 });
    expect(await handleSmsInbound(deps(), { signature: null, body: f.body })).toEqual({ status: 401 });
    // A signature made for a different body does not carry over.
    const other = signed({ From: PHONE, Body: 'START' });
    expect(await handleSmsInbound(deps(), { signature: other.signature, body: f.body })).toEqual({ status: 401 });
    expect(await optedOut()).toBe(false);
  });

  it('no token configured is 401; the console provider has no webhook (404)', async () => {
    const f = signed({ From: PHONE, Body: 'STOP' });
    expect(await handleSmsInbound({ ...deps(), authToken: undefined }, { signature: f.signature, body: f.body })).toEqual({
      status: 401,
    });
    expect(await handleSmsInbound({ ...deps(), provider: 'console' }, { signature: f.signature, body: f.body })).toEqual({
      status: 404,
    });
    expect(await optedOut()).toBe(false);
  });

  it('an unknown number gets the same 200 and changes nothing; nothing logs the number', async () => {
    const logs: string[] = [];
    const spies = ['log', 'warn', 'error'].map((k) =>
      vi.spyOn(console, k as 'log').mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      }),
    );
    const unknown = signed({ From: '+17875559999', Body: 'STOP' });
    const r = await handleSmsInbound(deps(), { signature: unknown.signature, body: unknown.body });
    const known = signed({ From: PHONE, Body: 'STOP' });
    await handleSmsInbound(deps(), { signature: known.signature, body: known.body });
    spies.forEach((s) => s.mockRestore());
    expect(r).toEqual({ status: 200 });
    expect(JSON.stringify(r)).not.toContain('7875559999');
    expect(logs.join('\n')).not.toContain(PHONE);
    expect(logs.join('\n')).not.toContain('7875550123');
  });
});
