import { describe, expect, it } from 'vitest';
import { clientIp, decideOtpSend, memoryOtpStore, type OtpLimits } from './otp-limits';
import { isCanonicalPhone, maskPhone, normalizePhone } from './phone';
import { ConsoleSender, SmsProviderError, TwilioVerifySender } from './sms';

describe('normalizePhone', () => {
  it.each([
    ['787-555-0100', '+17875550100'],
    ['(939) 555 0100', '+19395550100'],
    ['+1 787 555 0100', '+17875550100'],
    ['17875550100', '+17875550100'],
    ['+1 212 555 0100', '+12125550100'], // US mainland
  ])('%s → %s', (input, out) => {
    expect(normalizePhone(input)).toBe(out);
  });

  it.each([
    ['', 'empty'],
    ['abc', 'garbage'],
    ['555-0100', 'too short'],
    ['+1 416 555 0100', 'Canada (+1, not PR/US)'],
    ['+1 809 555 0100', 'Dominican Republic (+1, not PR/US)'],
    ['+34 612 345 678', 'Spain'],
    ['+52 55 1234 5678', 'Mexico'],
    ['7'.repeat(40), 'absurdly long'],
  ])('rejects %s (%s)', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it('honours the allowed calling codes', () => {
    expect(normalizePhone('+1 787 555 0100', ['+34'])).toBeNull();
  });

  it('isCanonicalPhone accepts only E.164 output', () => {
    expect(isCanonicalPhone('+17875550100')).toBe(true);
    expect(isCanonicalPhone('787-555-0100')).toBe(false);
    expect(isCanonicalPhone('+14165550100')).toBe(false);
  });

  it('masks numbers', () => {
    expect(maskPhone('+17875550100')).toBe('+1 •••-•••-0100');
  });
});

describe('OTP send limits', () => {
  const limits: OtpLimits = { perPhonePerHour: 3, perIpPerHour: 5, dailyAlarmThreshold: 8 };

  it('pure decision', () => {
    expect(decideOtpSend({ phoneLastHour: 2, ipLastHour: 4, allLastDay: 0 }, limits)).toEqual({ allowed: true, alarm: false });
    expect(decideOtpSend({ phoneLastHour: 3, ipLastHour: 0, allLastDay: 0 }, limits)).toEqual({ allowed: false, reason: 'PHONE_LIMIT' });
    expect(decideOtpSend({ phoneLastHour: 0, ipLastHour: 5, allLastDay: 0 }, limits)).toEqual({ allowed: false, reason: 'IP_LIMIT' });
    expect(decideOtpSend({ phoneLastHour: 0, ipLastHour: 0, allLastDay: 7 }, limits)).toEqual({ allowed: true, alarm: true });
  });

  it('limits per number and per IP over a sliding hour', async () => {
    const store = memoryOtpStore();
    const t0 = new Date('2027-01-15T12:00:00Z');
    const send = (phoneE164: string, ip: string | null, at = t0) =>
      store.checkAndRecord({ phoneE164, ip, now: at }, (c) => decideOtpSend(c, limits));

    for (let i = 0; i < 3; i++) expect((await send('+17875550100', '1.1.1.1')).allowed).toBe(true);
    expect(await send('+17875550100', '2.2.2.2')).toEqual({ allowed: false, reason: 'PHONE_LIMIT' });
    // same IP, other numbers: 2 more allowed (5 total), then blocked
    expect((await send('+17875550101', '1.1.1.1')).allowed).toBe(true);
    expect((await send('+17875550102', '1.1.1.1')).allowed).toBe(true);
    expect(await send('+17875550103', '1.1.1.1')).toEqual({ allowed: false, reason: 'IP_LIMIT' });
    // an hour later the number may send again; rejected attempts were not recorded
    const later = new Date(t0.getTime() + 3_600_001);
    expect((await send('+17875550100', '3.3.3.3', later)).allowed).toBe(true);
    expect(store.rows).toHaveLength(6);
  });

  it('raises the daily alarm without blocking', async () => {
    const store = memoryOtpStore();
    const t = new Date();
    let last;
    for (let i = 0; i < 8; i++) {
      last = await store.checkAndRecord({ phoneE164: `+1787555${String(i).padStart(4, '0')}`, ip: `10.0.0.${i}`, now: t }, (c) => decideOtpSend(c, limits));
    }
    expect(last).toEqual({ allowed: true, alarm: true });
  });

  it('reads the client IP from platform headers', () => {
    expect(clientIp(new Headers({ 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1' }))).toBe('9.9.9.9');
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.1.1.1, 10.0.0.1' }))).toBe('1.1.1.1');
    expect(clientIp(new Headers())).toBeNull();
    expect(clientIp(undefined)).toBeNull();
  });
});

describe('SMS senders', () => {
  it('ConsoleSender refuses production', async () => {
    await expect(new ConsoleSender('production').sendCode('+17875550100', '123456')).rejects.toThrow('production');
  });

  it('TwilioVerifySender starts and checks verifications without leaking credentials', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const responses = [
      new Response('{}', { status: 201 }),
      new Response(JSON.stringify({ status: 'approved' }), { status: 200 }),
      new Response(JSON.stringify({ status: 'pending' }), { status: 200 }),
      new Response('', { status: 404 }),
      new Response('', { status: 500 }),
    ];
    const sender = new TwilioVerifySender({
      accountSid: 'AC_test',
      authToken: 'tok_test',
      verifyServiceSid: 'VA_test',
      baseUrl: 'https://verify.test',
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init! });
        return responses.shift()!;
      },
    });
    await sender.sendCode('+17875550100');
    expect(calls[0]!.url).toBe('https://verify.test/v2/Services/VA_test/Verifications');
    expect(String(calls[0]!.init.body)).toContain('To=%2B17875550100');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toMatch(/^Basic /);
    expect(await sender.verifyCode('+17875550100', '123456')).toBe(true);
    expect(await sender.verifyCode('+17875550100', '123456')).toBe(false);
    expect(await sender.verifyCode('+17875550100', '123456')).toBe(false); // 404 = expired
    expect(await sender.verifyCode('+17875550100', 'not-a-code')).toBe(false); // no request made
    const err = await sender.verifyCode('+17875550100', '123456').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SmsProviderError);
    expect(String(err)).not.toContain('tok_test');
  });
});
