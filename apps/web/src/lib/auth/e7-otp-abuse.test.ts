// E7: 50 sign-in codes for one number / one IP → rate-limited; sends capped.
// Drives the real Better Auth handler (DB-backed rate limits + otp_send limits) against real Postgres,
// with a counting fake SMS sender. Fake values only.
import { getEnv } from '@mesero/env';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';

const state = vi.hoisted(() => ({ prisma: undefined as unknown as PrismaClient }));
vi.mock(import('lib/db'), async (orig) => ({ ...(await orig()), db: () => state.prisma }));
vi.mock('lib/env', () => ({
  env: () =>
    getEnv('web', {
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://unused@localhost/unused',
      DIRECT_URL: 'postgresql://unused@localhost/unused',
      SERVICE_JWT_PRIVATE_KEY: 'unused-in-this-test',
      SERVICE_PUBLIC_KEYS: '{}',
      CRON_SECRET: 'unused-cron-secret',
      EVENT_BUS: 'memory',
      BETTER_AUTH_SECRET: 'e7-test-secret-e7-test-secret-e7-test-secret',
      BETTER_AUTH_URL: 'http://localhost:3000',
      GOOGLE_CLIENT_ID: 'fake.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'fake',
      SMS_PROVIDER: 'console',
      OTP_RATE_LIMIT_PER_PHONE_HOUR: '5',
      OTP_RATE_LIMIT_PER_IP_HOUR: '20',
      OTP_ALLOWED_COUNTRY_CODES: '+1',
      BOT_PROTECTION_ENABLED: 'false',
      STRIPE_SECRET_KEY: 'sk_test_fake',
      STRIPE_WEBHOOK_SECRET: 'whsec_fake',
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_fake',
      STRIPE_PRICE_ID_SMALL: 'price_s',
      STRIPE_PRICE_ID_MEDIUM: 'price_m',
      STRIPE_PRICE_ID_LARGE: 'price_l',
    }),
}));

const { createAuth } = await import('./server');

const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('E7 sign-in code abuse (real handler, real Postgres)', () => {
  let t: CoreTestDb;
  const sent: string[] = [];
  let auth: ReturnType<typeof createAuth>;

  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
    auth = createAuth({
      sms: { name: 'counting-fake', sendCode: async (phone: string) => void sent.push(phone) },
      botCheck: async () => false,
      rateLimit: true, // production behaviour: Better Auth's DB-backed limits on
    });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    sent.length = 0;
    await t.prisma.rateLimit.deleteMany();
    await t.prisma.otpSend.deleteMany();
  });

  const sendOtp = (phoneNumber: string, ip: string) =>
    auth.handler(
      new Request('http://localhost:3000/api/auth/phone-number/send-otp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'x-real-ip': ip },
        body: JSON.stringify({ phoneNumber }),
      }),
    );

  async function fire(n: number, make: (i: number) => [string, string]) {
    const statuses: number[] = [];
    for (let i = 0; i < n; i++) statuses.push((await sendOtp(...make(i))).status);
    return statuses;
  }

  it('E7_50_codes_one_number_one_ip_are_rate_limited_and_sends_capped', async () => {
    const statuses = await fire(50, () => ['+17875550101', '203.0.113.10']);
    const ok = statuses.filter((s) => s === 200).length;
    expect(ok).toBeLessThanOrEqual(3); // DB-backed per-IP limit on send-otp (3/min)
    expect(statuses.filter((s) => s === 429).length).toBe(50 - ok);
    expect(sent.length).toBe(ok);
  });

  it('E7_50_codes_one_number_from_50_ips_are_capped_by_the_per_number_limit', async () => {
    // Rotating IPs defeats per-IP limits; the per-number hourly cap (5) must still hold (SMS pumping).
    const statuses = await fire(50, (i) => ['+17875550102', `198.51.100.${i + 1}`]);
    expect(sent.length).toBe(5);
    expect(statuses.filter((s) => s === 200).length).toBe(5);
    expect(statuses.filter((s) => s === 429).length).toBe(45);
    expect(await t.prisma.otpSend.count({ where: { phoneE164: '+17875550102' } })).toBe(5);
  });

  it('E7_50_codes_to_50_numbers_from_one_ip_are_rate_limited', async () => {
    const statuses = await fire(50, (i) => [`+1787555${String(2000 + i)}`, '203.0.113.20']);
    expect(sent.length).toBeLessThanOrEqual(3);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(47);
  });

  it('E7_non_PR_US_numbers_never_send', async () => {
    const statuses = await fire(5, (i) => [`+4416555010${i}`, `192.0.2.${i + 1}`]);
    expect(statuses.every((s) => s === 400)).toBe(true);
    expect(sent).toHaveLength(0);
  });
});
