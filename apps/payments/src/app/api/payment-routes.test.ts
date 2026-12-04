// T803 routes on real Postgres with FakeStripe: the match.completed consumer, POST /payments/{matchId}/confirm,
// the signed platform webhook (succeeded / failed / out-of-order / duplicate / refund / bad signature), and the
// cron routes' CRON_SECRET gate. Stripe is never called: the gateway is FakeStripe and signatures are made locally.
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import type { EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeStripe } from '../../domain/payments/gateway';
import type { PaymentDeps } from '../../domain/payments/payments';
import { balances } from '../../domain/ledger/ledger';
import { handleEvent } from '../../server/events/consumer';
import { apiRequest, authFor, expectProblem, makeKeys, type TestKeys } from '../../test/http-fixtures';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../test/payments-test-db';

const SECRET = 'whsec_test_fixture';
const CRON = 'cron-test-secret';
const state = vi.hoisted(() => ({
  publicKeys: {} as Record<string, string>,
  prisma: undefined as unknown,
  deps: undefined as unknown,
  webhookSecret: undefined as string | undefined,
}));
vi.mock('../../lib/env', () => ({
  env: () => ({
    SERVICE_PUBLIC_KEYS: state.publicKeys,
    STRIPE_SECRET_KEY: 'sk_test_fixture_not_a_key',
    STRIPE_LIVE_MODE_ALLOWED: false,
    STRIPE_WEBHOOK_SECRET: state.webhookSecret,
    CRON_SECRET: CRON,
  }),
}));
vi.mock('../../lib/db', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/db')>()), db: () => state.prisma }));
// The consumer also gets the Stripe-backed flow (Pago automático), built only for an auto-paid match.
const consumer = () => ({ ...(state.deps as PaymentDeps), flow: () => state.deps as PaymentDeps });
vi.mock('../../lib/deps', () => ({ paymentFlowDeps: () => state.deps, consumerDeps: () => consumer() }));

const webhook = await import('./webhooks/stripe/route');
const confirm = await import('./v1/payments/[matchId]/confirm/route');
const autoConfirmRoute = await import('./internal/payments/auto-confirm/route');
const reconcileRoute = await import('./internal/reconcile/route');

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const lib = new Stripe('sk_test_fixture_not_a_key');
const END = '2027-03-06T04:00:00.000Z';

function signedPost(event: object, secret = SECRET): Request {
  const body = JSON.stringify(event);
  return new Request('http://payments.test/api/webhooks/stripe', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': lib.webhooks.generateTestHeaderString({ payload: body, secret }) },
    body,
  });
}
const evt = (type: string, object: object, id = `evt_${randomUUID()}`) => ({ id, object: 'event', type, data: { object } });

run('payment routes (real Postgres, FakeStripe)', () => {
  let t: PaymentsTestDb;
  let keys: TestKeys;
  let stripe: FakeStripe;
  let R: string;
  let W: string;
  let OWNER: string;

  function completedEvent(matchId: string, over: Record<string, unknown> = {}): EventEnvelope {
    return {
      id: randomUUID(),
      type: 'marketplace.match.completed',
      occurredAt: END,
      aggregateId: matchId,
      aggregateVersion: 3,
      tenantId: R,
      data: { matchId, restaurantId: R, workerUserId: W, shiftId: randomUUID(), endAt: END, confirmedMinutes: 300, hourlyRateCents: 1800, scheduledMinutes: 300, ...over },
    } as unknown as EventEnvelope;
  }
  const confirmReq = async (matchId: string, body: unknown = {}, who = OWNER, tenant: string | null = R, scopes = ['payments:read', 'payments:write']) =>
    confirm.POST(apiRequest('POST', `/payments/${matchId}/confirm`, { headers: await authFor(keys, who, scopes, tenant ?? undefined), body }), { params: Promise.resolve({ matchId }) });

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
    state.webhookSecret = SECRET;
    state.deps = {
      prisma: t.prisma,
      stripe,
      fee: { enabled: false, bps: 0, minCents: 0, maxCents: 0 },
      adjustMaxMinutes: 120,
      autoConfirmHours: 24,
      now: () => new Date('2027-03-06T05:00:00.000Z'),
    } satisfies PaymentDeps;
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R}`, defaultPaymentMethodId: 'pm_card_visa' } });
    await t.prisma.connectedAccount.create({ data: { userId: W, stripeAccountId: `acct_${W}`, payoutsEnabled: true } });
  });

  it('match.completed creates one PENDING payment with the frozen rate; redelivery and a new event id change nothing', async () => {
    const matchId = randomUUID();
    const e = completedEvent(matchId);
    expect(await handleEvent(consumer(), e)).toBe('processed');
    expect(await handleEvent(consumer(), e)).toBe('duplicate');
    await handleEvent(consumer(), { ...completedEvent(matchId, { hourlyRateCents: 5000 }), aggregateVersion: 4 } as EventEnvelope);
    const rows = await t.prisma.payment.findMany({ where: { matchId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'PENDING', hourlyRateCents: 1800, scheduledMinutes: 300, proposedMinutes: 300, confirmedAt: null });
    expect(rows[0]!.autoConfirmAt!.toISOString()).toBe('2027-03-07T04:00:00.000Z');
  });

  it('confirm: 401 without a token, 404 for another restaurant / staff scopes / a worker; 200 PaymentDto for the owner', async () => {
    const matchId = randomUUID();
    await handleEvent(consumer(), completedEvent(matchId));
    expect((await confirm.POST(apiRequest('POST', `/payments/${matchId}/confirm`, { body: {} }), { params: Promise.resolve({ matchId }) })).status).toBe(401);
    await expectProblem(await confirmReq(matchId, {}, OWNER, randomUUID()), 404, 'NOT_FOUND');
    await expectProblem(await confirmReq(matchId, {}, W, null), 404, 'NOT_FOUND');
    expect((await confirmReq(matchId, {}, OWNER, R, ['payments:read'])).status).toBe(403);
    await expectProblem(await confirmReq(matchId, { confirmedMinutes: 200 }), 400, 'VALIDATION'); // no reason
    const res = await confirmReq(matchId, {});
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ matchId, status: 'SUCCEEDED', payCents: 9000, feeCents: 0, totalChargeCents: 9000, confirmedMinutes: 300 });
  });

  it('webhook: bad or missing signature → 400 and nothing recorded; missing secret → 500', async () => {
    const e = evt('payment_intent.succeeded', { id: 'pi_x' });
    expect((await webhook.POST(signedPost(e, 'whsec_wrong'))).status).toBe(400);
    const body = JSON.stringify(e);
    expect((await webhook.POST(new Request('http://payments.test/api/webhooks/stripe', { method: 'POST', body }))).status).toBe(400);
    expect(await t.prisma.stripeEvent.count({ where: { id: e.id } })).toBe(0);
    state.webhookSecret = undefined;
    expect((await webhook.POST(signedPost(e))).status).toBe(500);
  });

  it('webhook: requires_action → succeeded via payment_intent.succeeded (re-read), paid out once; duplicate and stale events ignored', async () => {
    stripe.nextCharge = 'requires_action';
    const matchId = randomUUID();
    await handleEvent(consumer(), completedEvent(matchId));
    expect(await (await confirmReq(matchId)).json()).toMatchObject({ status: 'REQUIRES_ACTION' });
    const p = await t.prisma.payment.findUniqueOrThrow({ where: { matchId } });

    // The snapshot says failed, but Stripe (re-read) says succeeded: the re-read wins.
    stripe.setIntent(p.stripePaymentIntentId!, { status: 'succeeded', chargeId: `ch_${stripe.tag}_x` });
    const ok = evt('payment_intent.succeeded', { id: p.stripePaymentIntentId, status: 'requires_payment_method', metadata: { paymentId: p.id } }, 'evt_ok_' + p.id);
    expect((await webhook.POST(signedPost(ok))).status).toBe(200);
    expect((await webhook.POST(signedPost(ok))).status).toBe(200); // duplicate
    const stale = evt('payment_intent.payment_failed', { id: p.stripePaymentIntentId, metadata: { paymentId: p.id } });
    expect((await webhook.POST(signedPost(stale))).status).toBe(200);

    const after = await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.status).toBe('SUCCEEDED');
    expect(stripe.transfers).toHaveLength(1);
    expect(Object.values(await balances(t.prisma, p.id)).reduce((a, x) => a + x, 0)).toBe(0);
    expect(await t.prisma.stripeEvent.count({ where: { id: ok.id } })).toBe(1);
  });

  it('webhook: an intent created before a crash (id never stored) is adopted through metadata.paymentId', async () => {
    const matchId = randomUUID();
    await handleEvent(consumer(), completedEvent(matchId));
    stripe.nextCharge = 'unavailable';
    await confirmReq(matchId); // confirmed, but Stripe "down": no intent stored
    const p = await t.prisma.payment.findUniqueOrThrow({ where: { matchId } });
    expect(p.stripePaymentIntentId).toBeNull();
    stripe.nextCharge = 'succeeded';
    const intent = await stripe.createCharge({ amountCents: 9000, customerId: 'c', paymentMethodId: 'pm', paymentId: p.id, matchId }, `mesero:charge:${p.id}`);
    expect((await webhook.POST(signedPost(evt('payment_intent.succeeded', { id: intent.id, metadata: { paymentId: p.id } })))).status).toBe(200);
    expect(await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: 'SUCCEEDED', stripePaymentIntentId: intent.id });
    // Another intent naming the same payment cannot take it over.
    const other = evt('payment_intent.succeeded', { id: 'pi_someone_else', metadata: { paymentId: p.id } });
    expect((await webhook.POST(signedPost(other))).status).toBe(200);
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).stripePaymentIntentId).toBe(intent.id);
  });

  it('webhook: charge.refunded (full) → REFUNDED with a balanced ledger; unknown types are recorded', async () => {
    const matchId = randomUUID();
    await handleEvent(consumer(), completedEvent(matchId));
    await confirmReq(matchId);
    const p = await t.prisma.payment.findUniqueOrThrow({ where: { matchId } });
    expect((await webhook.POST(signedPost(evt('charge.refunded', { id: p.stripeChargeId, payment_intent: p.stripePaymentIntentId, amount_refunded: 9000 })))).status).toBe(200);
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('REFUNDED');
    expect(Object.values(await balances(t.prisma, p.id)).reduce((a, x) => a + x, 0)).toBe(0);
    const other = evt('customer.created', { id: 'cus_x' });
    expect((await webhook.POST(signedPost(other))).status).toBe(200);
    expect(await t.prisma.stripeEvent.count({ where: { id: other.id } })).toBe(1);
  });

  it('cron routes need CRON_SECRET', async () => {
    for (const h of [autoConfirmRoute.POST, reconcileRoute.POST]) {
      expect((await h(new Request('http://payments.test/x', { method: 'POST' }))).status).toBe(401);
      expect((await h(new Request('http://payments.test/x', { method: 'POST', headers: { authorization: 'Bearer nope' } }))).status).toBe(401);
      expect((await h(new Request('http://payments.test/x', { method: 'POST', headers: { authorization: `Bearer ${CRON}` } }))).status).toBe(200);
    }
  });
});
