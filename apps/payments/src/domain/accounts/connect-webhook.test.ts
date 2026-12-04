// Connect event handling (T802) on real Postgres: dedupe by event id, re-read on account.updated, other types are
// recorded, and a failed re-read leaves no event record so Stripe's retry is applied.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../test/payments-test-db';
import { PaymentsError } from '../../server/errors';
import { startOnboarding, type AccountsDeps } from './accounts';
import { applyConnectEvent, type ConnectEvent } from './connect-webhook';
import { fakeStripe, type FakeStripe } from './stripe-fake';

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;

const accountEvent = (id: string, accountId: string): ConnectEvent => ({
  id,
  type: 'account.updated',
  data: { object: { id: accountId, payouts_enabled: false } }, // stale snapshot on purpose: must be re-read
});

run('Connect events (real Postgres)', () => {
  let t: PaymentsTestDb;
  let stripe: FakeStripe;
  let deps: AccountsDeps;
  let userId: string;
  let accountId: string;

  beforeAll(async () => {
    t = await createPaymentsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.connectedAccount.deleteMany();
    await t.prisma.stripeEvent.deleteMany();
    stripe = fakeStripe();
    deps = { prisma: t.prisma, stripe: stripe.api, coreUrl: 'https://core.test' };
    userId = randomUUID();
    await startOnboarding(deps, userId);
    accountId = 'acct_test_1';
  });

  it('account.updated applies the flags read back from Stripe and records the event', async () => {
    stripe.accounts.set(accountId, { id: accountId, details_submitted: true, charges_enabled: true, payouts_enabled: true });
    expect(await applyConnectEvent(deps, accountEvent('evt_1', accountId))).toBe('applied');

    const row = await t.prisma.connectedAccount.findUniqueOrThrow({ where: { userId } });
    expect([row.detailsSubmitted, row.chargesEnabled, row.payoutsEnabled]).toEqual([true, true, true]);
    expect(await t.prisma.stripeEvent.findUnique({ where: { id: 'evt_1' } })).toMatchObject({ type: 'account.updated', source: 'CONNECT' });
  });

  it('a duplicate delivery of the same event id is a no-op (no second re-read)', async () => {
    stripe.accounts.set(accountId, { id: accountId, details_submitted: true, charges_enabled: false, payouts_enabled: false });
    expect(await applyConnectEvent(deps, accountEvent('evt_dup', accountId))).toBe('applied');

    stripe.accounts.set(accountId, { id: accountId, details_submitted: true, charges_enabled: true, payouts_enabled: true });
    expect(await applyConnectEvent(deps, accountEvent('evt_dup', accountId))).toBe('duplicate');
    expect(stripe.retrieveCalls).toHaveLength(1);
    expect(await t.prisma.stripeEvent.count({ where: { id: 'evt_dup' } })).toBe(1);
  });

  it('other event types are recorded and change nothing', async () => {
    const event: ConnectEvent = { id: 'evt_other', type: 'payout.paid', data: { object: { id: 'po_1' } } };
    expect(await applyConnectEvent(deps, event)).toBe('recorded');
    expect(stripe.retrieveCalls).toHaveLength(0);
    expect(await t.prisma.stripeEvent.findUnique({ where: { id: 'evt_other' } })).toMatchObject({ source: 'CONNECT', type: 'payout.paid' });
  });

  it('an account we do not know is ignored, and the event is still recorded', async () => {
    expect(await applyConnectEvent(deps, accountEvent('evt_unknown', 'acct_nobody'))).toBe('ignored');
    expect(stripe.retrieveCalls).toHaveLength(0);
    expect(await t.prisma.stripeEvent.count({ where: { id: 'evt_unknown' } })).toBe(1);
  });

  it('when the re-read fails, nothing is written (no event record), so the retry is applied later', async () => {
    stripe.failNext(new Error('network down'));
    let caught: unknown;
    try {
      await applyConnectEvent(deps, accountEvent('evt_retry', accountId));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PaymentsError);
    expect((caught as PaymentsError).code).toBe('UNAVAILABLE');
    expect(await t.prisma.stripeEvent.count({ where: { id: 'evt_retry' } })).toBe(0);

    stripe.accounts.set(accountId, { id: accountId, details_submitted: true, charges_enabled: true, payouts_enabled: true });
    expect(await applyConnectEvent(deps, accountEvent('evt_retry', accountId))).toBe('applied');
  });
});
