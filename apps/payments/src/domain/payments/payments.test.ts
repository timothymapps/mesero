// The payment flow on real Postgres with FakeStripe (T803): the E24 cycle (rate × hours → charge → payout, ledger
// balanced, duplicates ignored, failed charge flagged), E26/E27 fee switch, idempotency under repeats and races.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../test/payments-test-db';
import { balances } from '../ledger/ledger';
import { FakeStripe } from './gateway';
import {
  applyIntent,
  applyRefund,
  autoConfirm,
  confirmPayment,
  createFromMatch,
  reconcile,
  REQUIRES_ACTION_TIMEOUT_MS,
  settleTransfer,
  type PaymentDeps,
} from './payments';
import { paymentsTx } from '../../lib/tx';
import { retryFailedCharges } from './methods';

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const FEE_OFF = { enabled: false, bps: 0, minCents: 0, maxCents: 0 };
const END = new Date('2027-03-06T04:00:00.000Z');

run('payment flow (real Postgres, FakeStripe)', () => {
  let t: PaymentsTestDb;
  let stripe: FakeStripe;
  let deps: PaymentDeps;
  let R: string;
  let W: string;
  let now: Date;

  const owner = () => ({ userId: randomUUID(), tenantId: R, scopes: ['payments:read', 'payments:write'] });

  async function completed(over: Partial<Parameters<typeof createFromMatch>[2]> = {}) {
    const matchId = randomUUID();
    await paymentsTx(t.prisma, (tx) =>
      createFromMatch(tx, deps, { matchId, restaurantId: R, workerUserId: W, hourlyRateCents: 1800, scheduledMinutes: 300, confirmedMinutes: 300, endAt: END.toISOString(), ...over }),
    );
    return matchId;
  }
  const events = async (type: string) => (await t.query(`SELECT count(*)::int AS n FROM outbox_event WHERE type = $1`, [type])).rows[0].n as number;
  const zero = (b: Record<string, number>) => Object.values(b).reduce((a, x) => a + x, 0);

  beforeAll(async () => {
    t = await createPaymentsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    stripe = new FakeStripe();
    R = randomUUID();
    W = randomUUID();
    now = new Date(END.getTime() + 3_600_000);
    deps = { prisma: t.prisma, stripe, fee: FEE_OFF, adjustMaxMinutes: 120, autoConfirmHours: 24, now: () => now };
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R.slice(0, 8)}`, defaultPaymentMethodId: 'pm_card_visa' } });
    await t.prisma.connectedAccount.create({ data: { userId: W, stripeAccountId: `acct_${W.slice(0, 8)}`, payoutsEnabled: true } });
  });

  it('E24/E26: rate × hours → charge → payout; fee 0; the worker gets exactly pay; every account settles', async () => {
    const matchId = await completed();
    const p = await confirmPayment(deps, owner(), matchId, {});
    expect(p).toMatchObject({ status: 'SUCCEEDED', confirmedMinutes: 300, payCents: 9000, feeCents: 0, totalChargeCents: 9000, stripeFeeCents: 291 });
    expect(p.stripeTransferId).toBe(`tr_${stripe.tag}_1`);
    expect(stripe.charges).toHaveLength(1);
    expect(stripe.charges[0]!.req).toMatchObject({ amountCents: 9000, paymentMethodId: 'pm_card_visa' });
    expect(stripe.charges[0]!.key).toBe(`mesero:charge:${p.id}`);
    expect(stripe.transfers[0]!.req).toMatchObject({ amountCents: 9000, sourceChargeId: `ch_${stripe.tag}_1` });
    const b = await balances(t.prisma, p.id);
    expect(zero(b)).toBe(0);
    expect(b).toMatchObject({ RESTAURANT_RECEIVABLE: 0, WORKER_PAYABLE: 0, PLATFORM_CASH: -291, STRIPE_FEES: 291 });
    expect(await events('payments.charge.succeeded')).toBeGreaterThanOrEqual(1);
    expect(await events('payments.payout.created')).toBeGreaterThanOrEqual(1);
  });

  it('E27: fee on (10%): restaurant charged pay + 10%, the worker still receives pay', async () => {
    const d = { ...deps, fee: { enabled: true, bps: 1000, minCents: 0, maxCents: 0 } };
    const matchId = await completed();
    const p = await confirmPayment(d, owner(), matchId, {});
    expect(p).toMatchObject({ payCents: 9000, feeCents: 900, totalChargeCents: 9900 });
    expect(stripe.charges[0]!.req.amountCents).toBe(9900);
    expect(stripe.transfers[0]!.req.amountCents).toBe(9000);
    const b = await balances(t.prisma, p.id);
    expect(zero(b)).toBe(0);
    expect(b).toMatchObject({ PLATFORM_FEE: -900, WORKER_PAYABLE: 0, RESTAURANT_RECEIVABLE: 0 });
  });

  it('repeats and races never charge or pay twice', async () => {
    const matchId = await completed();
    await paymentsTx(t.prisma, (tx) => createFromMatch(tx, deps, { matchId, restaurantId: R, workerUserId: W, hourlyRateCents: 9999, scheduledMinutes: 60, confirmedMinutes: 60 }));
    const results = await Promise.allSettled([1, 2, 3].map(() => confirmPayment(deps, owner(), matchId, {})));
    expect(results.every((r) => r.status === 'fulfilled' || (r.reason as { code?: string }).code === 'CONFLICT')).toBe(true);
    const again = await confirmPayment(deps, owner(), matchId, { confirmedMinutes: 200, adjustmentReason: 'late' });
    expect(again).toMatchObject({ status: 'SUCCEEDED', confirmedMinutes: 300, hourlyRateCents: 1800 });
    await reconcile(deps);
    expect(stripe.charges).toHaveLength(1);
    expect(stripe.transfers).toHaveLength(1);
    const entries = (await t.query(`SELECT memo, count(*)::int AS n FROM ledger_entry WHERE payment_id = $1 GROUP BY memo ORDER BY memo`, [again.id])).rows;
    expect(entries.map((r) => r.memo)).toEqual(['L1 accrue', 'L2 collect', 'L3 stripe fee', 'L4 pay out']);
  });

  it('only the restaurant (tenant + payments:write) can confirm; hours outside the window or without a reason are refused', async () => {
    const matchId = await completed();
    await expect(confirmPayment(deps, { ...owner(), tenantId: randomUUID() }, matchId, {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(confirmPayment(deps, { ...owner(), scopes: ['payments:read'] }, matchId, {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(confirmPayment(deps, owner(), randomUUID(), {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(confirmPayment(deps, owner(), matchId, { confirmedMinutes: 100, adjustmentReason: 'x' })).rejects.toMatchObject({ code: 'VALIDATION' });
    const p = await confirmPayment(deps, owner(), matchId, { confirmedMinutes: 270, adjustmentReason: 'salió temprano' });
    expect(p).toMatchObject({ confirmedMinutes: 270, payCents: 8100, adjustmentReason: 'salió temprano' });
  });

  it('0 minutes cancels: no Stripe call, no ledger', async () => {
    const matchId = await completed({ scheduledMinutes: 60, confirmedMinutes: 60 });
    const p = await confirmPayment(deps, owner(), matchId, { confirmedMinutes: 0, adjustmentReason: 'no se presentó' });
    expect(p.status).toBe('CANCELLED');
    expect(stripe.charges).toHaveLength(0);
    expect(await balances(t.prisma, p.id)).toEqual({});
  });

  it('declined card: FAILED + charge.failed; the worker is still paid from platform funds; receivable stays open', async () => {
    stripe.nextCharge = 'declined';
    const matchId = await completed();
    const p = await confirmPayment(deps, owner(), matchId, {});
    expect(p).toMatchObject({ status: 'FAILED', failureCode: 'card_declined' });
    expect(await events('payments.charge.failed')).toBe(1);
    expect(stripe.transfers[0]!.req).toMatchObject({ amountCents: 9000, sourceChargeId: null });
    const b = await balances(t.prisma, p.id);
    expect(zero(b)).toBe(0);
    expect(b).toMatchObject({ RESTAURANT_RECEIVABLE: 9000, WORKER_PAYABLE: 0, PLATFORM_CASH: -9000 });
  });

  it('T1106 charge.failed carries the whole charge, autoPaid and the shift end for the owner message', async () => {
    stripe.nextCharge = 'declined';
    const p = await confirmPayment(deps, owner(), await completed(), {});
    const row = await t.query('SELECT payload FROM outbox_event WHERE type = $1 AND aggregate_id = $2', ['payments.charge.failed', p.id]);
    expect(row.rows).toHaveLength(1);
    expect(row.rows[0].payload).toMatchObject({
      matchId: p.matchId,
      restaurantId: R,
      cents: 9000,
      autoPaid: false,
      shiftEndAt: END.toISOString(),
    });
  });

  it('no saved payment method → FAILED NO_PAYMENT_METHOD without calling Stripe for a charge', async () => {
    await t.prisma.customerRef.update({ where: { restaurantId: R }, data: { defaultPaymentMethodId: null } });
    const p = await confirmPayment(deps, owner(), await completed(), {});
    expect(p).toMatchObject({ status: 'FAILED', failureCode: 'NO_PAYMENT_METHOD' });
    expect(stripe.charges).toHaveLength(0);
  });

  it('requires_action → SUCCEEDED when Stripe reports it; an old failure afterwards is ignored', async () => {
    stripe.nextCharge = 'requires_action';
    const p = await confirmPayment(deps, owner(), await completed(), {});
    expect(p.status).toBe('REQUIRES_ACTION');
    expect(stripe.transfers).toHaveLength(0);
    stripe.setIntent(p.stripePaymentIntentId!, { status: 'succeeded', chargeId: `ch_late_${stripe.tag}` });
    await reconcile(deps);
    const after = await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after).toMatchObject({ status: 'SUCCEEDED', stripeChargeId: `ch_late_${stripe.tag}` });
    expect(after.stripeTransferId).not.toBeNull();
    await applyIntent(deps, p.id, { id: p.stripePaymentIntentId!, status: 'requires_payment_method', chargeId: null, amountCents: 9000, failureCode: 'card_declined' });
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('SUCCEEDED');
    expect(zero(await balances(t.prisma, p.id))).toBe(0);
  });

  it('requires_action past 24 h → FAILED (AUTHENTICATION_TIMEOUT) on reconcile', async () => {
    stripe.nextCharge = 'requires_action';
    const p = await confirmPayment(deps, owner(), await completed(), {});
    now = new Date(now.getTime() + REQUIRES_ACTION_TIMEOUT_MS + 60_000);
    expect((await reconcile(deps)).timedOut).toBe(1);
    expect(await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: 'FAILED', failureCode: 'AUTHENTICATION_TIMEOUT' });
  });

  it('transfer held while payouts are off, then paid by reconcile with the same key', async () => {
    await t.prisma.connectedAccount.update({ where: { userId: W }, data: { payoutsEnabled: false } });
    const p = await confirmPayment(deps, owner(), await completed(), {});
    expect(p.status).toBe('SUCCEEDED');
    expect(p.stripeTransferId).toBeNull();
    expect((await balances(t.prisma, p.id)).WORKER_PAYABLE).toBe(-9000);
    await t.prisma.connectedAccount.update({ where: { userId: W }, data: { payoutsEnabled: true } });
    expect((await reconcile(deps)).transferred).toBe(1);
    expect(stripe.transfers[0]!.key).toBe(`mesero:transfer:${p.id}`);
    expect((await balances(t.prisma, p.id)).WORKER_PAYABLE).toBe(0);
  });

  it('Stripe down at charge time: stays confirmed PENDING; reconcile charges it later, once', async () => {
    stripe.nextCharge = 'unavailable';
    const p = await confirmPayment(deps, owner(), await completed(), {});
    expect(p).toMatchObject({ status: 'PENDING', stripePaymentIntentId: null });
    stripe.nextCharge = 'succeeded';
    expect((await reconcile(deps)).charged).toBe(1);
    await reconcile(deps);
    expect(stripe.charges).toHaveLength(1);
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('SUCCEEDED');
  });

  it('auto-confirm: due and undisputed only, with the proposed hours; out-of-window proposals wait for a person', async () => {
    const due = await completed({ confirmedMinutes: 270, reason: 'salió temprano' });
    const disputed = await completed();
    await t.prisma.payment.update({ where: { matchId: disputed }, data: { disputedAt: now } });
    const odd = await completed({ confirmedMinutes: 30, reason: 'x' });
    expect(await autoConfirm(deps)).toEqual({ confirmed: 0, skipped: 0 }); // not due yet
    now = new Date(END.getTime() + 25 * 3_600_000);
    expect(await autoConfirm(deps)).toEqual({ confirmed: 1, skipped: 1 });
    expect(await t.prisma.payment.findUniqueOrThrow({ where: { matchId: due } })).toMatchObject({ status: 'SUCCEEDED', confirmedMinutes: 270 });
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { matchId: disputed } })).confirmedAt).toBeNull();
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { matchId: odd } })).confirmedAt).toBeNull();
  });

  it('full refund: REFUNDED, L5, ledger still balances; partial or repeated refunds change nothing', async () => {
    const p = await confirmPayment(deps, owner(), await completed(), {});
    expect(await applyRefund(deps, p.stripePaymentIntentId!, 100)).toBe('ignored');
    expect(await applyRefund(deps, p.stripePaymentIntentId!, 9000)).toBe('refunded');
    expect(await applyRefund(deps, p.stripePaymentIntentId!, 9000)).toBe('ignored');
    const b = await balances(t.prisma, p.id);
    expect(zero(b)).toBe(0);
    expect(b).toMatchObject({ PLATFORM_LOSS: 9000, WORKER_PAYABLE: 0 });
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('REFUNDED');
  });

  it('settleTransfer does nothing for a payment that has not settled', async () => {
    const matchId = await completed();
    const p = await t.prisma.payment.findUniqueOrThrow({ where: { matchId } });
    await settleTransfer(deps, p.id);
    expect(stripe.transfers).toHaveLength(0);
  });

  describe('T1303 transfer rejected by Stripe (failed charge, no platform funds)', () => {
    const alerts = async (paymentId: string) =>
      (await t.query(`SELECT payload FROM outbox_event WHERE type = 'payments.alert.raised' AND aggregate_id = $1`, [paymentId])).rows.map((r) => r.payload);
    const row = (id: string) => t.prisma.payment.findUniqueOrThrow({ where: { id } });
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it('held → the rejection bumps the attempt → the next reconcile pays once with the new key', async () => {
      stripe.nextCharge = 'declined';
      stripe.transferRejection = 'balance_insufficient';
      const p = await confirmPayment(deps, owner(), await completed(), {});
      expect(p).toMatchObject({ status: 'FAILED', stripeTransferId: null, transferAttempt: 1 });
      expect(stripe.transferKeysTried).toEqual([`mesero:transfer:${p.id}`]);
      expect((await balances(t.prisma, p.id)).WORKER_PAYABLE).toBe(-9000);
      const logged = JSON.stringify((console.warn as unknown as { mock: { calls: unknown[] } }).mock.calls);
      expect(logged).toContain('balance_insufficient');
      expect(logged).not.toMatch(/acct_|9000/);

      stripe.transferRejection = null; // the platform's balance was topped up
      expect((await reconcile(deps)).transferred).toBe(1);
      const after = await row(p.id);
      expect(after.stripeTransferId).toBe(`tr_${stripe.tag}_1`);
      expect(after.transferAttempt).toBe(1);
      expect(stripe.transfers).toHaveLength(1);
      expect(stripe.transfers[0]!.key).toBe(`mesero:transfer:${p.id}:1`);
      expect((await balances(t.prisma, p.id)).WORKER_PAYABLE).toBe(0);
      await reconcile(deps);
      expect(stripe.transfers).toHaveLength(1);
      expect(await alerts(p.id)).toHaveLength(0);
    });

    it('a network error keeps the key: no bump, the retry reuses mesero:transfer:<id>', async () => {
      stripe.nextCharge = 'declined';
      stripe.transferUnavailable = true;
      const p = await confirmPayment(deps, owner(), await completed(), {});
      await reconcile(deps);
      expect((await row(p.id)).transferAttempt).toBe(0);
      stripe.transferUnavailable = false;
      await reconcile(deps);
      expect(stripe.transferKeysTried).toEqual([`mesero:transfer:${p.id}`, `mesero:transfer:${p.id}`, `mesero:transfer:${p.id}`]);
      expect(stripe.transfers.map((x) => x.key)).toEqual([`mesero:transfer:${p.id}`]);
    });

    it('after the restaurant re-charges, the transfer uses the charge and a fresh key (no replayed error)', async () => {
      stripe.nextCharge = 'declined';
      stripe.transferRejection = 'balance_insufficient';
      const p = await confirmPayment(deps, owner(), await completed(), {});
      stripe.transferRejection = null;
      stripe.nextCharge = 'succeeded';
      expect(await retryFailedCharges(deps, R)).toBe(1);
      const after = await row(p.id);
      expect(after).toMatchObject({ status: 'SUCCEEDED', chargeAttempt: 1, transferAttempt: 1 });
      expect(after.stripeTransferId).not.toBeNull();
      expect(stripe.transfers[0]!).toMatchObject({ key: `mesero:transfer:${p.id}:1`, req: { sourceChargeId: after.stripeChargeId } });
      expect(zero(await balances(t.prisma, p.id))).toBe(0);
    });

    it('raises payments.alert.raised TRANSFER_REJECTED once, after N rejections (ids only)', async () => {
      const d = { ...deps, transferAlertAttempts: 3 };
      stripe.nextCharge = 'declined';
      stripe.transferRejection = 'balance_insufficient';
      const p = await confirmPayment(d, owner(), await completed(), {});
      await reconcile(d);
      expect(await alerts(p.id)).toHaveLength(0);
      await reconcile(d);
      expect((await row(p.id)).transferAttempt).toBe(3);
      expect(await alerts(p.id)).toEqual([{ kind: 'TRANSFER_REJECTED', paymentId: p.id, matchId: p.matchId }]);
      await reconcile(d);
      expect((await row(p.id)).transferAttempt).toBe(4);
      expect(await alerts(p.id)).toHaveLength(1);
      expect(new Set(stripe.transferKeysTried).size).toBe(4);
      expect(stripe.transfers).toHaveLength(0);
    });
  });
});
