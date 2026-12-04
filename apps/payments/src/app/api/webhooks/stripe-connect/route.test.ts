// Stripe Connect webhook route (T802) with real signatures: the stripe library signs fixture payloads with a test
// secret. Bad signatures are 400 and write nothing; a missing secret is a generic 500; repeats are no-ops.
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startOnboarding, type AccountsDeps } from '../../../../domain/accounts/accounts';
import { fakeStripe, type FakeStripe } from '../../../../domain/accounts/stripe-fake';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../../../test/payments-test-db';

const SECRET = 'whsec_test_fixture';
const state = vi.hoisted(() => ({ prisma: undefined as unknown, stripe: undefined as unknown, secret: undefined as string | undefined, webhooks: undefined as unknown }));
vi.mock('../../../../lib/deps', () => ({
  paymentsDeps: () => ({ prisma: state.prisma, stripe: state.stripe, coreUrl: 'https://core.test', webhooks: state.webhooks, connectWebhookSecret: state.secret }),
}));

const { POST } = await import('./route');

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const URL_ = 'http://payments.test/api/webhooks/stripe-connect';
const lib = new Stripe('sk_test_fixture');

function signed(event: object, secret = SECRET): { body: string; signature: string } {
  const body = JSON.stringify(event);
  return { body, signature: lib.webhooks.generateTestHeaderString({ payload: body, secret }) };
}

function post(body: string, signature: string | null): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (signature !== null) headers['stripe-signature'] = signature;
  return new Request(URL_, { method: 'POST', headers, body });
}

const accountUpdated = (id: string, eventId = `evt_${randomUUID()}`) => ({
  id: eventId,
  object: 'event',
  type: 'account.updated',
  data: { object: { id, object: 'account', payouts_enabled: false } },
});

run('stripe-connect webhook (real Postgres, signed fixtures)', () => {
  let t: PaymentsTestDb;
  let stripe: FakeStripe;
  let deps: AccountsDeps;
  let userId: string;

  beforeAll(async () => {
    t = await createPaymentsTestDb();
    state.prisma = t.prisma;
    state.webhooks = lib.webhooks;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.connectedAccount.deleteMany();
    await t.prisma.stripeEvent.deleteMany();
    stripe = fakeStripe();
    state.stripe = stripe.api;
    state.secret = SECRET;
    deps = { prisma: t.prisma, stripe: stripe.api, coreUrl: 'https://core.test' };
    userId = randomUUID();
    await startOnboarding(deps, userId);
  });

  it('a valid account.updated updates the flags from the re-read account', async () => {
    stripe.accounts.set('acct_test_1', { id: 'acct_test_1', details_submitted: true, charges_enabled: true, payouts_enabled: true });
    const { body, signature } = signed(accountUpdated('acct_test_1', 'evt_valid'));

    const res = await POST(post(body, signature));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    const row = await t.prisma.connectedAccount.findUniqueOrThrow({ where: { userId } });
    expect([row.detailsSubmitted, row.chargesEnabled, row.payoutsEnabled]).toEqual([true, true, true]);
  });

  it('a duplicate delivery is answered 200 and changes nothing', async () => {
    const { body, signature } = signed(accountUpdated('acct_test_1', 'evt_twice'));
    expect((await POST(post(body, signature))).status).toBe(200);
    stripe.accounts.set('acct_test_1', { id: 'acct_test_1', details_submitted: true, charges_enabled: true, payouts_enabled: true });
    const again = await POST(post(body, signature));
    expect(again.status).toBe(200);
    expect(stripe.retrieveCalls).toHaveLength(1);
    const row = await t.prisma.connectedAccount.findUniqueOrThrow({ where: { userId } });
    expect(row.payoutsEnabled).toBe(false);
  });

  it('a bad signature is 400 and writes nothing, even for a valid-looking payload', async () => {
    stripe.accounts.set('acct_test_1', { id: 'acct_test_1', details_submitted: true, charges_enabled: true, payouts_enabled: true });
    const { body, signature } = signed(accountUpdated('acct_test_1', 'evt_forged'), 'whsec_someone_else');
    const res = await POST(post(body, signature));
    expect(res.status).toBe(400);
    expect(await t.prisma.stripeEvent.count({ where: { id: 'evt_forged' } })).toBe(0);
    expect(stripe.retrieveCalls).toHaveLength(0);
    expect((await t.prisma.connectedAccount.findUniqueOrThrow({ where: { userId } })).payoutsEnabled).toBe(false);
  });

  it('a missing signature is 400; a tampered body is 400', async () => {
    const { body, signature } = signed(accountUpdated('acct_test_1', 'evt_tamper'));
    expect((await POST(post(body, null))).status).toBe(400);
    expect((await POST(post(body.replace('acct_test_1', 'acct_test_9'), signature))).status).toBe(400);
    expect(await t.prisma.stripeEvent.count()).toBe(0);
  });

  it('no webhook secret configured is a generic 500 (fails closed)', async () => {
    const { body, signature } = signed(accountUpdated('acct_test_1', 'evt_nosecret'));
    state.secret = undefined;
    const res = await POST(post(body, signature));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/secret|whsec/i);
    expect(await t.prisma.stripeEvent.count()).toBe(0);
  });

  it('an unknown account is ignored with 200; other event types are recorded with 200', async () => {
    const unknown = signed(accountUpdated('acct_nobody', 'evt_unknown_acct'));
    expect((await POST(post(unknown.body, unknown.signature))).status).toBe(200);
    expect(await t.prisma.stripeEvent.count({ where: { id: 'evt_unknown_acct' } })).toBe(1);

    const other = signed({ id: 'evt_payout', object: 'event', type: 'payout.paid', data: { object: { id: 'po_1' } } });
    expect((await POST(post(other.body, other.signature))).status).toBe(200);
    expect(await t.prisma.stripeEvent.findUnique({ where: { id: 'evt_payout' } })).toMatchObject({ type: 'payout.paid', source: 'CONNECT' });
    expect(stripe.retrieveCalls).toHaveLength(0);
  });

  it('a Stripe re-read failure is a 503 with nothing recorded, so Stripe redelivers', async () => {
    const { body, signature } = signed(accountUpdated('acct_test_1', 'evt_flaky'));
    stripe.failNext(new Error('timeout talking to api.stripe.com'));
    const res = await POST(post(body, signature));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(/timeout|stripe\.com/);
    expect(await t.prisma.stripeEvent.count({ where: { id: 'evt_flaky' } })).toBe(0);

    stripe.accounts.set('acct_test_1', { id: 'acct_test_1', details_submitted: true, charges_enabled: true, payouts_enabled: true });
    expect((await POST(post(body, signature))).status).toBe(200);
  });
});
