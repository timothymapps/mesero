// SMS senders (T702). Twilio is driven through an injected fetch (nothing real is called); the console sender's
// output is spied on. The number never appears in a code, a log line, or an error.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleSmsSender, TwilioSmsSender } from './sender';

const TO = '+17875550123';
const SID = 'ACtest000000000000000000000000000';
const TOKEN = 'test-token-value';
const MSID = 'MGtest000000000000000000000000000';

function twilio(fetchImpl: typeof fetch) {
  return new TwilioSmsSender({ accountSid: SID, authToken: TOKEN, messagingServiceSid: MSID, fetch: fetchImpl });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('TwilioSmsSender', () => {
  it('posts a form-encoded Messages request with basic auth and the messaging service', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fake = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), init: init ?? {} });
      return json(201, { sid: 'SM1' });
    }) as unknown as typeof fetch;

    const r = await twilio(fake).send(TO, 'Hola');
    expect(r).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    const call = seen[0] as { url: string; init: RequestInit };
    expect(call.url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`);
    expect(call.init.method).toBe('POST');
    const headers = call.init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Basic ${Buffer.from(`${SID}:${TOKEN}`).toString('base64')}`);
    expect(headers['content-type']).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(String(call.init.body));
    expect(form.get('To')).toBe(TO);
    expect(form.get('Body')).toBe('Hola');
    expect(form.get('MessagingServiceSid')).toBe(MSID);
  });

  it('maps 429 and 5xx to retryable, and a network failure to retryable NETWORK', async () => {
    expect(await twilio(async () => json(429, {})).send(TO, 'x')).toEqual({ ok: false, retryable: true, code: 'PROVIDER_429' });
    expect(await twilio(async () => json(503, {})).send(TO, 'x')).toEqual({ ok: false, retryable: true, code: 'PROVIDER_503' });
    const down = await twilio(async () => {
      throw new TypeError('fetch failed');
    }).send(TO, 'x');
    expect(down).toEqual({ ok: false, retryable: true, code: 'NETWORK' });
  });

  it('maps Twilio 21610 to a non-retryable OPTED_OUT, and other 4xx to non-retryable', async () => {
    expect(await twilio(async () => json(400, { code: 21610, message: 'unsubscribed' })).send(TO, 'x')).toEqual({
      ok: false,
      retryable: false,
      code: 'OPTED_OUT',
    });
    expect(await twilio(async () => json(400, { code: 21211 })).send(TO, 'x')).toEqual({
      ok: false,
      retryable: false,
      code: 'PROVIDER_400',
    });
    // A non-JSON error body is still just a 4xx.
    expect(await twilio(async () => new Response('nope', { status: 401 })).send(TO, 'x')).toEqual({
      ok: false,
      retryable: false,
      code: 'PROVIDER_401',
    });
  });

  it('never puts the number in a code, even when the provider echoes it in the error message', async () => {
    const echo = await twilio(async () => json(400, { code: 21614, message: `${TO} is not a mobile number` })).send(TO, 'x');
    expect(JSON.stringify(echo)).not.toContain(TO);
    expect(JSON.stringify(echo)).not.toContain('7875550123');
  });
});

describe('ConsoleSmsSender', () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('succeeds and logs only the masked last two digits', async () => {
    expect(await new ConsoleSmsSender().send(TO, 'Hola')).toEqual({ ok: true });
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(line).toContain('[sms] console send');
    expect(line).toContain('23');
    expect(line).not.toContain(TO);
    expect(line).not.toContain('7875550123');
    expect(line).not.toContain('Hola');
  });
});
