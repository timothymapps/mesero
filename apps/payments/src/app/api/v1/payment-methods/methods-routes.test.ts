// T804 prep routes on real Postgres with FakeStripe: card setup (customer once, SetupIntent per visit), saving the
// card only from a SetupIntent of this restaurant's customer, retrying failed charges after a new card (P8),
// earnings (own only), charges (tenant only, feeEnabled), and the pricing quote.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeStripe } from '../../../../domain/payments/gateway';
import { applySetupSucceeded } from '../../../../domain/payments/methods';
import { confirmPayment, createFromMatch, type PaymentDeps } from '../../../../domain/payments/payments';
import { balances } from '../../../../domain/ledger/ledger';
import { paymentsTx } from '../../../../lib/tx';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../../../test/payments-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown, deps: undefined as unknown, feeEnabled: false }));
vi.mock('../../../../lib/env', () => ({
  env: () => ({
    SERVICE_PUBLIC_KEYS: state.publicKeys,
    PLATFORM_FEE_ENABLED: state.feeEnabled,
    PLATFORM_FEE_BPS: 1000,
    PLATFORM_FEE_MIN_CENTS: 0,
    PLATFORM_FEE_MAX_CENTS: 0,
  }),
}));
vi.mock('../../../../lib/db', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../lib/db')>()), db: () => state.prisma }));
vi.mock('../../../../lib/deps', () => ({ paymentFlowDeps: () => state.deps }));

const setup = await import('./setup/route');
const confirmCard = await import('./confirm/route');
const card = await import('./route');
const earningsRoute = await import('../earnings/route');
const chargesRoute = await import('../charges/route');
const quoteRoute = await import('../pricing/quote/route');

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const RW = ['payments:read', 'payments:write'];

run('payment methods, earnings, charges, quote (real Postgres, FakeStripe)', () => {
  let t: PaymentsTestDb;
  let keys: TestKeys;
  let stripe: FakeStripe;
  let deps: PaymentDeps;
  let R: string;
  let W: string;
  let OWNER: string;

  const as = async (user: string, scopes: string[], tenant?: string) => ({ headers: await authFor(keys, user, scopes, tenant) });
  async function completedAndConfirmed(over: { minutes?: number; end?: string } = {}) {
    const matchId = randomUUID();
    await paymentsTx(t.prisma, (tx) =>
      createFromMatch(tx, deps, {
        matchId,
        restaurantId: R,
        workerUserId: W,
        hourlyRateCents: 1800,
        scheduledMinutes: 300,
        confirmedMinutes: over.minutes ?? 300,
        restaurantName: 'La Placita',
        endAt: over.end ?? '2027-03-06T04:00:00.000Z',
        ...(over.minutes && over.minutes !== 300 ? { reason: 'ajuste' } : {}),
      }),
    );
    return matchId;
  }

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
    stripe = new FakeStripe();
    R = randomUUID();
    W = randomUUID();
    OWNER = randomUUID();
    state.feeEnabled = false;
    deps = { prisma: t.prisma, stripe, fee: { enabled: false, bps: 0, minCents: 0, maxCents: 0 }, adjustMaxMinutes: 120, autoConfirmHours: 24, now: () => new Date('2027-03-06T05:00:00.000Z') };
    state.deps = deps;
    await t.prisma.connectedAccount.create({ data: { userId: W, stripeAccountId: `acct_${W}`, payoutsEnabled: true } });
  });

  it('setup: tenant + payments:write only; the customer is created once, a SetupIntent per visit', async () => {
    expect((await setup.POST(apiRequest('POST', '/payment-methods/setup'), noParams())).status).toBe(401);
    expect((await setup.POST(apiRequest('POST', '/payment-methods/setup', await as(OWNER, ['payments:read'], R)), noParams())).status).toBe(403);
    await expectProblem(await setup.POST(apiRequest('POST', '/payment-methods/setup', await as(W, RW)), noParams()), 403, 'FORBIDDEN_TENANT');
    const a = await setup.POST(apiRequest('POST', '/payment-methods/setup', await as(OWNER, RW, R)), noParams());
    const b = await setup.POST(apiRequest('POST', '/payment-methods/setup', await as(OWNER, RW, R)), noParams());
    expect(a.status).toBe(200);
    expect((await a.json()).clientSecret).toMatch(/_secret_/);
    expect((await b.json()).clientSecret).toMatch(/_secret_/);
    expect(stripe.customers).toHaveLength(1);
    expect(stripe.customers[0]!.key).toBe(`mesero:customer:${R}`);
    expect(stripe.setupIntents.size).toBe(2);
    expect(await t.prisma.customerRef.count({ where: { restaurantId: R } })).toBe(1);
  });

  it('Stripe down during setup → 503 UNAVAILABLE without Stripe text', async () => {
    stripe.setupUnavailable = true;
    const body = await expectProblem(await setup.POST(apiRequest('POST', '/payment-methods/setup', await as(OWNER, RW, R)), noParams()), 503, 'UNAVAILABLE');
    expect(JSON.stringify(body)).not.toMatch(/stripe/i);
  });

  it('confirm card: saved only when the SetupIntent succeeded for THIS restaurant; GET shows brand + last4', async () => {
    await setup.POST(apiRequest('POST', '/payment-methods/setup', await as(OWNER, RW, R)), noParams());
    const [mine] = [...stripe.setupIntents.keys()];
    const post = async (setupIntentId: unknown, tenant = R) =>
      confirmCard.POST(apiRequest('POST', '/payment-methods/confirm', { ...(await as(OWNER, RW, tenant)), body: { setupIntentId } }), noParams());
    expect(await (await card.GET(apiRequest('GET', '/payment-methods', await as(OWNER, RW, R)), noParams())).json()).toBeNull();
    expect(await (await post(mine)).json()).toEqual({ saved: false }); // not completed yet
    stripe.completeSetup(mine!);
    // Another restaurant cannot save this restaurant's SetupIntent as its card.
    const R2 = randomUUID();
    await setup.POST(apiRequest('POST', '/payment-methods/setup', await as(OWNER, RW, R2)), noParams());
    expect(await (await post(mine, R2)).json()).toEqual({ saved: false });
    await expectProblem(await post('pi_not_a_setup'), 400, 'VALIDATION');
    expect(await (await post(mine)).json()).toEqual({ saved: true });
    expect(await (await card.GET(apiRequest('GET', '/payment-methods', await as(OWNER, RW, R)), noParams())).json()).toEqual({ brand: 'visa', last4: '4242' });
    expect((await t.prisma.customerRef.findUniqueOrThrow({ where: { restaurantId: R2 } })).defaultPaymentMethodId).toBeNull();
  });

  it('a new card retries failed charges once each (P8): receivable settled, worker not paid twice', async () => {
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R}` } });
    const matchId = await completedAndConfirmed();
    const failed = await confirmPayment(deps, { userId: OWNER, tenantId: R, scopes: RW }, matchId, {});
    expect(failed).toMatchObject({ status: 'FAILED', failureCode: 'NO_PAYMENT_METHOD' });
    expect(stripe.transfers).toHaveLength(1); // the worker is paid anyway
    stripe.setupIntents.set('seti_x', { id: 'seti_x', key: 'k', status: 'succeeded', customerId: `cus_${R}`, paymentMethodId: 'pm_card_visa' });
    expect(await applySetupSucceeded(deps, 'seti_x')).toBe('saved');
    const after = await t.prisma.payment.findUniqueOrThrow({ where: { matchId } });
    expect(after).toMatchObject({ status: 'SUCCEEDED', chargeAttempt: 1 });
    expect(stripe.charges[0]!.key).toBe(`mesero:charge:${after.id}:1`);
    expect(stripe.transfers).toHaveLength(1);
    const b = await balances(t.prisma, after.id);
    expect(b).toMatchObject({ RESTAURANT_RECEIVABLE: 0, WORKER_PAYABLE: 0 });
    expect(Object.values(b).reduce((x, y) => x + y, 0)).toBe(0);
    expect(await applySetupSucceeded(deps, 'seti_x')).toBe('saved'); // again: nothing left to retry
    expect(stripe.charges).toHaveLength(1);
  });

  it('earnings: only the acting worker, newest first, with rate, hours and name; date filter', async () => {
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R}`, defaultPaymentMethodId: 'pm_card_visa' } });
    const older = await completedAndConfirmed({ end: '2027-03-01T04:00:00.000Z' });
    const newer = await completedAndConfirmed({ minutes: 270 });
    await confirmPayment(deps, { userId: OWNER, tenantId: R, scopes: RW }, older, {});
    const res = await earningsRoute.GET(apiRequest('GET', '/earnings', await as(W, ['payments:read'])), noParams());
    const body = await res.json();
    expect(body.items.map((i: { matchId: string }) => i.matchId)).toEqual([newer, older]);
    expect(body.items[0]).toMatchObject({ restaurantName: 'La Placita', hourlyRateCents: 1800, minutes: 270, payCents: null, status: 'PENDING', paidAt: null });
    expect(body.items[1]).toMatchObject({ minutes: 300, payCents: 9000, status: 'SUCCEEDED' });
    expect(body.items[1].paidAt).not.toBeNull();
    const filtered = await (await earningsRoute.GET(apiRequest('GET', '/earnings?from=2027-03-05T00:00:00.000Z', await as(W, ['payments:read'])), noParams())).json();
    expect(filtered.items).toHaveLength(1);
    expect((await (await earningsRoute.GET(apiRequest('GET', '/earnings', await as(randomUUID(), ['payments:read'])), noParams())).json()).items).toEqual([]);
  });

  it('charges: tenant must match; feeEnabled follows the flag; amounts null until confirmed', async () => {
    const matchId = await completedAndConfirmed();
    await expectProblem(await chargesRoute.GET(apiRequest('GET', `/charges?restaurantId=${R}`, await as(OWNER, RW, randomUUID())), noParams()), 403, 'FORBIDDEN_TENANT');
    await expectProblem(await chargesRoute.GET(apiRequest('GET', '/charges', await as(OWNER, RW, R)), noParams()), 400, 'VALIDATION');
    const body = await (await chargesRoute.GET(apiRequest('GET', `/charges?restaurantId=${R}`, await as(OWNER, RW, R)), noParams())).json();
    expect(body.feeEnabled).toBe(false);
    expect(body.items[0]).toMatchObject({ matchId, workerUserId: W, proposedMinutes: 300, confirmedMinutes: null, payCents: null, status: 'PENDING', disputed: false });
    state.feeEnabled = true;
    expect((await (await chargesRoute.GET(apiRequest('GET', `/charges?restaurantId=${R}`, await as(OWNER, RW, R)), noParams())).json()).feeEnabled).toBe(true);
  });

  it('quote: E26 fee off → 0; E27 10% → pay + 10%; validation', async () => {
    const q = async (qs: string) => quoteRoute.GET(apiRequest('GET', `/pricing/quote?${qs}`, await as(OWNER, ['payments:read'], R)), noParams());
    expect(await (await q('hourlyRateCents=1800&minutes=300')).json()).toEqual({ payCents: 9000, feeCents: 0, totalChargeCents: 9000, feeEnabled: false });
    state.feeEnabled = true;
    expect(await (await q('hourlyRateCents=1800&minutes=300')).json()).toEqual({ payCents: 9000, feeCents: 900, totalChargeCents: 9900, feeEnabled: true });
    expect(await (await q('hourlyRateCents=1725&minutes=7')).json()).toMatchObject({ payCents: 201 }); // 201.25 → 201
    await expectProblem(await q('hourlyRateCents=abc&minutes=300'), 400, 'VALIDATION');
  });
});
