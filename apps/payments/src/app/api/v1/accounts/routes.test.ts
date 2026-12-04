// Worker payout routes (T802): scopes (401/403), the 404 before onboarding, the create-once POST, and a Stripe
// outage that never shows Stripe's message.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeStripe, type FakeStripe } from '../../../../domain/accounts/stripe-fake';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../../../test/payments-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown, stripe: undefined as unknown }));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/db')>()),
  db: () => state.prisma,
}));
vi.mock('../../../../lib/deps', () => ({
  paymentsDeps: () => ({ prisma: state.prisma, stripe: state.stripe, coreUrl: 'https://core.test' }),
}));

const root = await import('./route');
const me = await import('./me/route');

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const WORKER = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000a2';

run('payout account routes (real Postgres)', () => {
  let t: PaymentsTestDb;
  let keys: TestKeys;
  let stripe: FakeStripe;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createPaymentsTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.connectedAccount.deleteMany();
    stripe = fakeStripe();
    state.stripe = stripe.api;
  });

  it('no token is 401 on both routes; the wrong scope is 403', async () => {
    expect((await root.POST(apiRequest('POST', '/accounts'), noParams())).status).toBe(401);
    expect((await me.GET(apiRequest('GET', '/accounts/me'), noParams())).status).toBe(401);
    await expectProblem(
      await root.POST(apiRequest('POST', '/accounts', { headers: await authFor(keys, WORKER, ['payments:read']) }), noParams()),
      403,
      'FORBIDDEN',
    );
    await expectProblem(
      await me.GET(apiRequest('GET', '/accounts/me', { headers: await authFor(keys, WORKER, ['payments:write']) }), noParams()),
      403,
      'FORBIDDEN',
    );
  });

  it('GET /accounts/me is 404 until onboarding was started', async () => {
    await expectProblem(
      await me.GET(apiRequest('GET', '/accounts/me', { headers: await authFor(keys, WORKER, ['payments:read']) }), noParams()),
      404,
      'NOT_FOUND',
    );
  });

  it('POST /accounts returns the onboarding link, creates the account once, and status follows', async () => {
    const headers = await authFor(keys, WORKER, ['payments:write']);
    const first = await root.POST(apiRequest('POST', '/accounts', { headers }), noParams());
    expect(first.status).toBe(200);
    const body = (await first.json()) as Record<string, unknown>;
    expect(body).toEqual({ onboardingUrl: expect.stringMatching(/^https:\/\/connect\.stripe\.com\//) });
    expect(JSON.stringify(body)).not.toMatch(/@|acct_test_\d+"/);

    const again = await root.POST(apiRequest('POST', '/accounts', { headers }), noParams());
    expect(again.status).toBe(200);
    expect(stripe.createCalls).toHaveLength(1);

    const status = await me.GET(apiRequest('GET', '/accounts/me', { headers: await authFor(keys, WORKER, ['payments:read']) }), noParams());
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ detailsSubmitted: false, chargesEnabled: false, payoutsEnabled: false });

    // Each worker sees only their own account.
    await expectProblem(
      await me.GET(apiRequest('GET', '/accounts/me', { headers: await authFor(keys, OTHER, ['payments:read']) }), noParams()),
      404,
      'NOT_FOUND',
    );
  });

  it('a Stripe outage is 503 UNAVAILABLE with no Stripe text, and nothing is stored', async () => {
    const userId = randomUUID();
    stripe.failNext(new Error('No such customer: cus_secret_123'));
    const res = await root.POST(apiRequest('POST', '/accounts', { headers: await authFor(keys, userId, ['payments:write']) }), noParams());
    const problem = await expectProblem(res, 503, 'UNAVAILABLE');
    expect(JSON.stringify(problem)).not.toMatch(/cus_secret|No such customer/);
    expect(await t.prisma.connectedAccount.count({ where: { userId } })).toBe(0);
  });
});
