// Worker payout accounts (T802) on real Postgres: one Express account per worker, status, and the account.updated
// re-read. Stripe is the fake from stripe-fake.ts; no network.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../test/payments-test-db';
import { PaymentsError } from '../../server/errors';
import { accountStatus, applyAccountUpdated, startOnboarding, type AccountsDeps } from './accounts';
import { fakeStripe, type FakeStripe } from './stripe-fake';

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof PaymentsError ? e.code : `other:${(e as Error).name}`;
  }
  return 'resolved';
}

run('worker payout accounts (real Postgres)', () => {
  let t: PaymentsTestDb;
  let stripe: FakeStripe;
  let deps: AccountsDeps;

  beforeAll(async () => {
    t = await createPaymentsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.connectedAccount.deleteMany();
    stripe = fakeStripe();
    deps = { prisma: t.prisma, stripe: stripe.api, coreUrl: 'https://core.test' };
  });

  it('startOnboarding creates the account once (keyed by the user) and returns a fresh link each time', async () => {
    const userId = randomUUID();
    const first = await startOnboarding(deps, userId);
    const second = await startOnboarding(deps, userId);

    expect(stripe.createCalls).toHaveLength(1);
    expect(stripe.createCalls[0]?.idempotencyKey).toBe(`mesero:account:${userId}:1`);
    const params = stripe.createCalls[0]?.params ?? {};
    expect(params).toMatchObject({
      country: 'US',
      business_type: 'individual',
      metadata: { userId },
      // Express via controller properties; Stripe holds negative-balance liability and collects requirements.
      controller: { stripe_dashboard: { type: 'express' }, fees: { payer: 'application' }, losses: { payments: 'stripe' }, requirement_collection: 'stripe' },
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    });
    expect(params).not.toHaveProperty('type');
    // Stripe collects the worker's details itself: none of them are sent by us.
    expect(Object.keys(params).sort()).toEqual(['business_type', 'capabilities', 'controller', 'country', 'metadata']);

    expect(stripe.linkCalls).toHaveLength(2);
    expect(stripe.linkCalls[1]).toEqual({
      account: 'acct_test_1',
      type: 'account_onboarding',
      refresh_url: 'https://core.test/me/payouts?refresh=1',
      return_url: 'https://core.test/me/payouts?done=1',
    });
    expect(first.onboardingUrl).toMatch(/^https:\/\/connect\.stripe\.com\//);
    expect(second.onboardingUrl).toMatch(/^https:\/\/connect\.stripe\.com\//);
    expect(await t.prisma.connectedAccount.count({ where: { userId } })).toBe(1);
  });

  it('concurrent calls for one worker leave exactly one row, and both get a link', async () => {
    const userId = randomUUID();
    const results = await Promise.all([startOnboarding(deps, userId), startOnboarding(deps, userId)]);
    expect(results.every((r) => r.onboardingUrl.startsWith('https://connect.stripe.com/'))).toBe(true);
    expect(await t.prisma.connectedAccount.count({ where: { userId } })).toBe(1);
  });

  it('without CORE_URL nothing is created at Stripe: UNAVAILABLE', async () => {
    const userId = randomUUID();
    expect(await codeOf(startOnboarding({ ...deps, coreUrl: undefined }, userId))).toBe('UNAVAILABLE');
    expect(stripe.createCalls).toHaveLength(0);
    expect(await t.prisma.connectedAccount.count({ where: { userId } })).toBe(0);
  });

  it('a Stripe failure is UNAVAILABLE, keeps Stripe\'s message out of the error, and writes no row', async () => {
    const userId = randomUUID();
    stripe.failNext(new Error('Invalid API Key provided: sk_test_leaked_value'));
    let caught: unknown;
    try {
      await startOnboarding(deps, userId);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PaymentsError);
    expect((caught as PaymentsError).code).toBe('UNAVAILABLE');
    expect((caught as Error).message).not.toMatch(/sk_test|Invalid API Key/);
    expect(await t.prisma.connectedAccount.count({ where: { userId } })).toBe(0);
  });

  it('accountStatus: NOT_FOUND without a row, the stored flags with one', async () => {
    const userId = randomUUID();
    expect(await codeOf(accountStatus(t.prisma, userId))).toBe('NOT_FOUND');

    await startOnboarding(deps, userId);
    expect(await accountStatus(t.prisma, userId)).toEqual({ detailsSubmitted: false, chargesEnabled: false, payoutsEnabled: false });
  });

  it('applyAccountUpdated takes the flags from a fresh retrieve, not from the event', async () => {
    const userId = randomUUID();
    await startOnboarding(deps, userId);
    stripe.accounts.set('acct_test_1', { id: 'acct_test_1', details_submitted: true, charges_enabled: true, payouts_enabled: true });

    expect(await applyAccountUpdated(deps, 'acct_test_1')).toBe('updated');
    expect(stripe.retrieveCalls).toEqual(['acct_test_1']);
    expect(await accountStatus(t.prisma, userId)).toEqual({ detailsSubmitted: true, chargesEnabled: true, payoutsEnabled: true });
  });

  it('applyAccountUpdated ignores an account we do not know, without calling Stripe', async () => {
    expect(await applyAccountUpdated(deps, 'acct_unknown')).toBe('ignored');
    expect(stripe.retrieveCalls).toHaveLength(0);
  });
});
