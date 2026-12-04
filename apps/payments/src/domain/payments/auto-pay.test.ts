// Pago automático (T1105) on real Postgres with FakeStripe. Completed shifts go through the real consumer
// (handleEvent), so the transaction, the post-commit charge and redeliveries are exercised together.
import { randomUUID } from 'node:crypto';
import { PutAutoPayBody, type EventEnvelope } from '@mesero/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handleEvent, type ConsumerDeps } from '../../server/events/consumer';
import { PaymentsError } from '../../server/errors';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../test/payments-test-db';
import { balances } from '../ledger/ledger';
import { getAutoPay, putAutoPay } from './auto-pay';
import { FakeStripe } from './gateway';
import { reconcile, type PaymentDeps } from './payments';

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const FEE_OFF = { enabled: false, bps: 0, minCents: 0, maxCents: 0 };
const END = '2027-03-06T04:00:00.000Z';

run('E36 Pago automático (real Postgres, FakeStripe)', () => {
  let t: PaymentsTestDb;
  let stripe: FakeStripe;
  let deps: PaymentDeps;
  let consumer: ConsumerDeps;
  let R: string;
  let W: string;
  let W2: string;

  const owner = (tenant = R) => ({ userId: randomUUID(), tenantId: tenant, scopes: ['payments:read', 'payments:write', 'payments:autopay'] });
  const zero = (b: Record<string, number>) => Object.values(b).reduce((a, x) => a + x, 0);
  const paymentFor = (matchId: string) => t.prisma.payment.findUniqueOrThrow({ where: { matchId } });
  const eventCount = async (type: string) => (await t.query(`SELECT count(*)::int AS n FROM outbox_event WHERE type = $1`, [type])).rows[0].n as number;

  /** A marketplace.match.completed envelope for one shift (aggregate = the match, version 3). */
  function completed(workerUserId: string, over: Record<string, unknown> = {}): EventEnvelope {
    const matchId = randomUUID();
    return {
      id: randomUUID(),
      type: 'marketplace.match.completed',
      schemaVersion: 1,
      occurredAt: END,
      aggregateId: matchId,
      aggregateVersion: 3,
      tenantId: R,
      data: { matchId, restaurantId: R, workerUserId, shiftId: randomUUID(), endAt: END, confirmedMinutes: 300, hourlyRateCents: 1800, scheduledMinutes: 300, ...over },
    } as unknown as EventEnvelope;
  }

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
    W2 = randomUUID();
    const now = new Date(new Date(END).getTime() + 3_600_000);
    deps = { prisma: t.prisma, stripe, fee: FEE_OFF, adjustMaxMinutes: 120, autoConfirmHours: 24, now: () => now };
    consumer = { prisma: t.prisma, autoConfirmHours: 24, now: () => now, flow: () => deps };
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R}`, defaultPaymentMethodId: 'pm_card_visa' } });
    await t.prisma.connectedAccount.create({ data: { userId: W, stripeAccountId: `acct_${W}`, payoutsEnabled: true } });
  });

  it('E36 ALL: a completed shift is charged and the worker paid without confirming hours; redelivery charges nothing more', async () => {
    await putAutoPay(t.prisma, owner(), R, { mode: 'ALL' });
    const e = completed(W);
    expect(await handleEvent(consumer, e)).toBe('processed');
    const p = await paymentFor(e.aggregateId);
    expect(p).toMatchObject({ autoPaid: true, status: 'SUCCEEDED', confirmedMinutes: 300, payCents: 9000, totalChargeCents: 9000 });
    expect(p.confirmedAt).not.toBeNull();
    expect(stripe.charges).toHaveLength(1);
    expect(stripe.charges[0]!.key).toBe(`mesero:charge:${p.id}`); // stripeIdempotencyKey('charge', id, 0): no suffix
    expect(stripe.transfers).toHaveLength(1);
    expect(zero(await balances(t.prisma, p.id))).toBe(0);

    expect(await handleEvent(consumer, e)).toBe('duplicate'); // same event id
    expect(await handleEvent(consumer, { ...e, id: randomUUID() })).toBe('stale'); // new id, same aggregate version
    expect(stripe.charges).toHaveLength(1);
    expect(stripe.transfers).toHaveLength(1);
    expect(await eventCount('payments.charge.succeeded')).toBe(1);
  });

  it('E36 OFF (no setting): the payment stays PENDING for the owner and Stripe is never called', async () => {
    const e = completed(W);
    expect(await handleEvent(consumer, e)).toBe('processed');
    expect(await paymentFor(e.aggregateId)).toMatchObject({ autoPaid: false, status: 'PENDING', confirmedAt: null });
    expect(stripe.charges).toHaveLength(0);
    expect(stripe.transfers).toHaveLength(0);
  });

  it('E36 SELECTED: the listed worker is auto-paid, an unlisted worker is not, and the list must name known workers', async () => {
    const o = owner();
    const bad = await putAutoPay(t.prisma, o, R, { mode: 'SELECTED', workerUserIds: [W2] }).catch((err: unknown) => err);
    expect(bad).toMatchObject({ code: 'VALIDATION', fields: { workerUserIds: 'unknown worker' } }); // W2 has no payment yet

    await handleEvent(consumer, completed(W)); // W has a payment at R (PENDING, not auto-paid: setting still OFF)
    await handleEvent(consumer, completed(W2));
    await putAutoPay(t.prisma, o, R, { mode: 'SELECTED', workerUserIds: [W] });
    expect(await getAutoPay(t.prisma, o, R)).toMatchObject({ mode: 'SELECTED', workerUserIds: [W] });

    const listed = completed(W);
    const unlisted = completed(W2);
    await handleEvent(consumer, listed);
    await handleEvent(consumer, unlisted);
    expect(await paymentFor(listed.aggregateId)).toMatchObject({ autoPaid: true, status: 'SUCCEEDED' });
    expect(await paymentFor(unlisted.aggregateId)).toMatchObject({ autoPaid: false, status: 'PENDING' });
    expect(stripe.charges).toHaveLength(1);
  });

  it('E36 changing the setting never changes an existing payment: a shift completed before ALL stays PENDING', async () => {
    const before = completed(W);
    await handleEvent(consumer, before);
    await putAutoPay(t.prisma, owner(), R, { mode: 'ALL' });
    expect(await paymentFor(before.aggregateId)).toMatchObject({ autoPaid: false, status: 'PENDING', confirmedAt: null });
    expect(stripe.charges).toHaveLength(0);
    const after = completed(W);
    await handleEvent(consumer, after);
    expect(await paymentFor(after.aggregateId)).toMatchObject({ autoPaid: true, status: 'SUCCEEDED' });
  });

  it('E36 enabling ALL or SELECTED without a saved card is refused with 422 paymentMethod=required and saves nothing', async () => {
    await t.prisma.customerRef.update({ where: { restaurantId: R }, data: { defaultPaymentMethodId: null } });
    for (const body of [{ mode: 'ALL' as const }, { mode: 'SELECTED' as const, workerUserIds: [W] }]) {
      const err = await putAutoPay(t.prisma, owner(), R, body).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(PaymentsError);
      expect(err).toMatchObject({ code: 'UNPROCESSABLE', status: 422, fields: { paymentMethod: 'required' } });
    }
    expect(await t.prisma.autoPaySetting.count({ where: { restaurantId: R } })).toBe(0);
    expect(await t.prisma.autoPayWorker.count({ where: { restaurantId: R } })).toBe(0);
    expect(await getAutoPay(t.prisma, owner(), R)).toMatchObject({ mode: 'OFF', hasPaymentMethod: false, updatedAt: null });
    expect(await putAutoPay(t.prisma, owner(), R, { mode: 'OFF' })).toMatchObject({ mode: 'OFF' }); // OFF needs no card
  });

  it('E36 a declined card: the payment is FAILED, payments.charge.failed is emitted and the worker is still paid', async () => {
    stripe.nextCharge = 'declined';
    await putAutoPay(t.prisma, owner(), R, { mode: 'ALL' });
    const e = completed(W);
    expect(await handleEvent(consumer, e)).toBe('processed');
    expect(await paymentFor(e.aggregateId)).toMatchObject({ autoPaid: true, status: 'FAILED', failureCode: 'card_declined' });
    expect(await eventCount('payments.charge.failed')).toBe(1);
    expect(stripe.transfers).toHaveLength(1); // failed-charge policy: paid from the platform balance
    expect(stripe.transfers[0]!.req.sourceChargeId).toBeNull();
  });

  it('E36 hours outside the owner window stay PENDING for the owner; any other failure is rethrown and recovered by reconciliation', async () => {
    await putAutoPay(t.prisma, owner(), R, { mode: 'ALL' });
    const far = completed(W, { confirmedMinutes: 600 }); // 300 scheduled, window 120
    expect(await handleEvent(consumer, far)).toBe('processed');
    expect(await paymentFor(far.aggregateId)).toMatchObject({ autoPaid: true, status: 'PENDING', confirmedAt: null });
    expect(stripe.charges).toHaveLength(0);

    const realCreate = stripe.createCharge.bind(stripe);
    stripe.createCharge = async () => {
      throw new Error('stripe exploded');
    };
    const broken = completed(W);
    await expect(handleEvent(consumer, broken)).rejects.toThrow('stripe exploded'); // the events route answers 500
    // The consumer's transaction committed before the charge: the payment exists and is confirmed, not charged yet.
    expect(await paymentFor(broken.aggregateId)).toMatchObject({ autoPaid: true, confirmedAt: expect.any(Date), stripePaymentIntentId: null });

    stripe.createCharge = realCreate;
    expect(await handleEvent(consumer, broken)).toBe('duplicate'); // redelivery: confirmed, so auto-pay skips it
    expect(stripe.charges).toHaveLength(0);
    await reconcile(deps); // the daily reconciliation charges confirmed, uncharged payments with the same key
    expect(await paymentFor(broken.aggregateId)).toMatchObject({ status: 'SUCCEEDED' });
    expect(stripe.charges).toHaveLength(1);
  });

  it('E36 the setting is read and written only with the matching tenant and the payments:autopay scope', async () => {
    await expect(putAutoPay(t.prisma, owner(randomUUID()), R, { mode: 'OFF' })).rejects.toMatchObject({ code: 'FORBIDDEN_TENANT' });
    await expect(getAutoPay(t.prisma, owner(randomUUID()), R)).rejects.toMatchObject({ code: 'FORBIDDEN_TENANT' });
    const manager = { userId: randomUUID(), tenantId: R, scopes: ['payments:read', 'payments:write'] };
    await expect(putAutoPay(t.prisma, manager, R, { mode: 'OFF' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('E36 the body contract: SELECTED takes 1 to 500 workers; OFF and ALL take none', () => {
    expect(PutAutoPayBody.safeParse({ mode: 'SELECTED' }).success).toBe(false);
    expect(PutAutoPayBody.safeParse({ mode: 'SELECTED', workerUserIds: [] }).success).toBe(false);
    expect(PutAutoPayBody.safeParse({ mode: 'ALL', workerUserIds: [W] }).success).toBe(false);
    expect(PutAutoPayBody.safeParse({ mode: 'OFF' }).success).toBe(true);
    expect(PutAutoPayBody.safeParse({ mode: 'SELECTED', workerUserIds: [W] }).success).toBe(true);
  });
});
