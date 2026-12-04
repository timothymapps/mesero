// Gate M8 (MIGRATION_PLAN): a full test-mode cycle (hourly rate → hours → charge → payout) through the real routes;
// the ledger of every payment balances to zero; no live key is present; no fee while the flag is off (E24, E26, E27).
// Stripe is FakeStripe (no network); webhooks are signed locally with the stripe library's test helper.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { balances } from '../domain/ledger/ledger';
import { FakeStripe } from '../domain/payments/gateway';
import type { PaymentDeps } from '../domain/payments/payments';
import { isLiveKey, stripeClient } from '../lib/stripe';
import { handleEvent } from '../server/events/consumer';
import { apiRequest, authFor, makeKeys, noParams, type TestKeys } from '../test/http-fixtures';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../test/payments-test-db';

const SECRET = 'whsec_test_fixture';
const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown, deps: undefined as unknown, feeEnabled: false }));
vi.mock('../lib/env', () => ({
  env: () => ({
    SERVICE_PUBLIC_KEYS: state.publicKeys,
    STRIPE_SECRET_KEY: 'sk_test_fixture_not_a_key',
    STRIPE_LIVE_MODE_ALLOWED: false,
    STRIPE_WEBHOOK_SECRET: SECRET,
    PLATFORM_FEE_ENABLED: state.feeEnabled,
    PLATFORM_FEE_BPS: 1000,
    PLATFORM_FEE_MIN_CENTS: 0,
    PLATFORM_FEE_MAX_CENTS: 0,
  }),
}));
vi.mock('../lib/db', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/db')>()), db: () => state.prisma }));
// The consumer also gets the Stripe-backed flow (Pago automático), built only for an auto-paid match.
const consumer = () => ({ ...(state.deps as PaymentDeps), flow: () => state.deps as PaymentDeps });
vi.mock('../lib/deps', () => ({ paymentFlowDeps: () => state.deps, consumerDeps: () => consumer() }));

const webhook = await import('../app/api/webhooks/stripe/route');
const confirm = await import('../app/api/v1/payments/[matchId]/confirm/route');
const chargesRoute = await import('../app/api/v1/charges/route');
const earningsRoute = await import('../app/api/v1/earnings/route');
const quoteRoute = await import('../app/api/v1/pricing/quote/route');

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const lib = new Stripe('sk_test_fixture_not_a_key');
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

run('Gate M8: test-mode payment cycle', () => {
  let t: PaymentsTestDb;
  let keys: TestKeys;
  let stripe: FakeStripe;
  const R = randomUUID();
  const W = randomUUID();
  const OWNER = randomUUID();
  const RW = ['payments:read', 'payments:write'];

  const completed = (matchId: string, rate: number, minutes: number): EventEnvelope =>
    ({
      id: randomUUID(),
      type: 'marketplace.match.completed',
      occurredAt: '2027-03-06T04:00:00.000Z',
      aggregateId: matchId,
      aggregateVersion: 3,
      tenantId: R,
      data: { matchId, restaurantId: R, workerUserId: W, shiftId: randomUUID(), endAt: '2027-03-06T04:00:00.000Z', confirmedMinutes: minutes, hourlyRateCents: rate, scheduledMinutes: minutes, restaurantName: 'La Placita' },
    }) as unknown as EventEnvelope;
  const doConfirm = async (matchId: string) =>
    (await confirm.POST(apiRequest('POST', `/payments/${matchId}/confirm`, { headers: await authFor(keys, OWNER, RW, R), body: {} }), { params: Promise.resolve({ matchId }) })).json();
  const signed = (event: object) => {
    const body = JSON.stringify(event);
    return new Request('http://payments.test/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': lib.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) },
      body,
    });
  };
  const sum = (b: Record<string, number>) => Object.values(b).reduce((x, y) => x + y, 0);

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createPaymentsTestDb();
    state.prisma = t.prisma;
    stripe = new FakeStripe();
    state.deps = { prisma: t.prisma, stripe, fee: { enabled: false, bps: 0, minCents: 0, maxCents: 0 }, adjustMaxMinutes: 120, autoConfirmHours: 24, now: () => new Date('2027-03-06T05:00:00.000Z') } satisfies PaymentDeps;
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R}`, defaultPaymentMethodId: 'pm_card_visa' } });
    await t.prisma.connectedAccount.create({ data: { userId: W, stripeAccountId: `acct_${W}`, payoutsEnabled: true } });
  });
  afterAll(async () => {
    await t?.close();
  });

  it('E24/E26: $17.25/h × 7:45 → charge → payout; the worker gets exactly rate × hours; fee 0 and no fee anywhere', async () => {
    const matchId = randomUUID();
    expect(await handleEvent(consumer(), completed(matchId, 1725, 465))).toBe('processed');
    const quote = await (await quoteRoute.GET(apiRequest('GET', '/pricing/quote?hourlyRateCents=1725&minutes=465', { headers: await authFor(keys, OWNER, RW, R) }), noParams())).json();
    expect(quote).toEqual({ payCents: 13369, feeCents: 0, totalChargeCents: 13369, feeEnabled: false }); // 133.6875 → 133.69
    expect(await doConfirm(matchId)).toMatchObject({ status: 'SUCCEEDED', payCents: 13369, feeCents: 0, totalChargeCents: 13369 });
    expect(stripe.charges.at(-1)!.req.amountCents).toBe(13369);
    expect(stripe.transfers.at(-1)!.req.amountCents).toBe(13369);
    const charges = await (await chargesRoute.GET(apiRequest('GET', `/charges?restaurantId=${R}`, { headers: await authFor(keys, OWNER, RW, R) }), noParams())).json();
    expect(charges.feeEnabled).toBe(false);
    const earnings = await (await earningsRoute.GET(apiRequest('GET', '/earnings', { headers: await authFor(keys, W, ['payments:read']) }), noParams())).json();
    expect(earnings.items[0]).toMatchObject({ matchId, payCents: 13369, status: 'SUCCEEDED' });
    expect(earnings.items[0].paidAt).not.toBeNull();
  });

  it('E24: a delayed authentication completes by webhook; the duplicate webhook is ignored; a failed charge is flagged', async () => {
    stripe.nextCharge = 'requires_action';
    const a = randomUUID();
    await handleEvent(consumer(), completed(a, 1800, 300));
    expect(await doConfirm(a)).toMatchObject({ status: 'REQUIRES_ACTION' });
    const p = await t.prisma.payment.findUniqueOrThrow({ where: { matchId: a } });
    stripe.setIntent(p.stripePaymentIntentId!, { status: 'succeeded', chargeId: `ch_${stripe.tag}_auth` });
    const event = { id: `evt_${randomUUID()}`, object: 'event', type: 'payment_intent.succeeded', data: { object: { id: p.stripePaymentIntentId, metadata: { paymentId: p.id } } } };
    expect((await webhook.POST(signed(event))).status).toBe(200);
    const transfers = stripe.transfers.length;
    expect((await webhook.POST(signed(event))).status).toBe(200);
    expect(stripe.transfers.length).toBe(transfers);
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('SUCCEEDED');

    stripe.nextCharge = 'declined';
    const b = randomUUID();
    await handleEvent(consumer(), completed(b, 1800, 300));
    expect(await doConfirm(b)).toMatchObject({ status: 'FAILED', failureCode: 'card_declined' });
    const flagged = await t.query(`SELECT count(*)::int AS n FROM outbox_event WHERE type = 'payments.charge.failed'`);
    expect(flagged.rows[0].n).toBe(1);
    stripe.nextCharge = 'succeeded';
  });

  it('E27: fee on (10%) → restaurant charged pay + 10%, the worker receives pay', async () => {
    state.feeEnabled = true;
    (state.deps as PaymentDeps).fee = { enabled: true, bps: 1000, minCents: 0, maxCents: 0 };
    const matchId = randomUUID();
    await handleEvent(consumer(), completed(matchId, 1800, 300));
    expect(await doConfirm(matchId)).toMatchObject({ payCents: 9000, feeCents: 900, totalChargeCents: 9900 });
    expect(stripe.transfers.at(-1)!.req.amountCents).toBe(9000);
    state.feeEnabled = false;
    (state.deps as PaymentDeps).fee = { enabled: false, bps: 0, minCents: 0, maxCents: 0 };
  });

  it('every payment ledger balances to zero', async () => {
    const ids = (await t.prisma.payment.findMany({ select: { id: true } })).map((p) => p.id);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    for (const id of ids) expect(sum(await balances(t.prisma, id))).toBe(0);
  });

  it('no live key: refused in code, and none tracked in the repository', () => {
    expect(isLiveKey('sk_live_x')).toBe(true);
    expect(isLiveKey('rk_live_x')).toBe(true);
    expect(() => stripeClient({ STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_LIVE_MODE_ALLOWED: false } as never)).toThrow();
    let tracked = '';
    try {
      tracked = execFileSync('git', ['grep', '-I', '-l', '-E', '(sk|rk)_live_[0-9A-Za-z]{16,}|whsec_[0-9A-Za-z]{24,}', '--', '.'], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch (e) {
      if ((e as { status?: number }).status !== 1) throw e; // 1 = no match
    }
    expect(tracked).toBe('');
  });
});
