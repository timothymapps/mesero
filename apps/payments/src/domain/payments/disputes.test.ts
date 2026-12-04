// T805 on real Postgres with FakeStripe: dispute window and parties, auto-confirm blocked by an open dispute, admin
// resolution and write-off, the ledger audit (every state's expected balances, and a tampered ledger caught), and
// alerts (ids only).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { paymentsTx } from '../../lib/tx';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../test/payments-test-db';
import { balances } from '../ledger/ledger';
import { applyPlatformEvent } from '../webhooks/platform';
import { auditLedgers, expectedBalances, ledgerMatches, openDispute, resolveDispute, writeOff } from './disputes';
import { FakeStripe } from './gateway';
import { retryFailedCharges } from './methods';
import { applyRefund, autoConfirm, confirmPayment, createFromMatch, reconcile, type PaymentDeps } from './payments';

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const END = new Date('2027-03-06T04:00:00.000Z');
const RW = ['payments:read', 'payments:write'];
const ADMIN = { userId: randomUUID(), tenantId: undefined, scopes: ['payments:admin'] };

run('disputes, write-offs, ledger audit (real Postgres, FakeStripe)', () => {
  let t: PaymentsTestDb;
  let stripe: FakeStripe;
  let deps: PaymentDeps & { disputeWindowHours: number };
  let R: string;
  let W: string;
  let now: Date;

  const owner = () => ({ userId: randomUUID(), tenantId: R, scopes: RW });
  const worker = () => ({ userId: W, tenantId: undefined, scopes: RW });
  async function completed() {
    const matchId = randomUUID();
    await paymentsTx(t.prisma, (tx) =>
      createFromMatch(tx, deps, { matchId, restaurantId: R, workerUserId: W, hourlyRateCents: 1800, scheduledMinutes: 300, confirmedMinutes: 300, endAt: END.toISOString() }),
    );
    return matchId;
  }
  const alerts = async (paymentId: string) =>
    (await t.query(`SELECT payload FROM outbox_event WHERE type = 'payments.alert.raised' AND aggregate_id = $1`, [paymentId])).rows.map(
      (r) => (r.payload as { data?: { kind: string }; kind?: string }).data?.kind ?? (r.payload as { kind: string }).kind,
    );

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
    deps = { prisma: t.prisma, stripe, fee: { enabled: false, bps: 0, minCents: 0, maxCents: 0 }, adjustMaxMinutes: 120, autoConfirmHours: 24, disputeWindowHours: 48, now: () => now };
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R}`, defaultPaymentMethodId: 'pm_card_visa' } });
    await t.prisma.connectedAccount.create({ data: { userId: W, stripeAccountId: `acct_${W}`, payoutsEnabled: true } });
  });

  it('either side may dispute inside the window; strangers get 404; it blocks auto-confirm and raises DISPUTE_OPENED', async () => {
    const matchId = await completed();
    await expect(openDispute(deps, { userId: randomUUID(), tenantId: undefined, scopes: RW }, matchId, { reason: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(openDispute(deps, { ...owner(), tenantId: randomUUID() }, matchId, { reason: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(openDispute(deps, worker(), matchId, { reason: '' })).rejects.toMatchObject({ code: 'VALIDATION' });
    const p = await openDispute(deps, worker(), matchId, { reason: 'Trabajé 6 horas, no 5' });
    expect(p).toMatchObject({ disputedBy: W, disputeReason: 'Trabajé 6 horas, no 5' });
    expect((await openDispute(deps, owner(), matchId, { reason: 'otra' })).disputedBy).toBe(W); // already open
    expect(await alerts(p.id)).toEqual(['DISPUTE_OPENED']);
    now = new Date(END.getTime() + 30 * 3_600_000);
    await autoConfirm(deps);
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { matchId } })).confirmedAt).toBeNull();
    await expect(confirmPayment(deps, owner(), matchId, {})).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('the window closes PAY_DISPUTE_WINDOW_HOURS after the shift end', async () => {
    const matchId = await completed();
    now = new Date(END.getTime() + 48 * 3_600_000 + 1000);
    await expect(openDispute(deps, owner(), matchId, { reason: 'tarde' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('admin resolution: payments:admin only, a reason, any minutes; then confirmed and charged once', async () => {
    const matchId = await completed();
    await openDispute(deps, worker(), matchId, { reason: 'más horas' });
    await expect(resolveDispute(deps, owner(), matchId, { confirmedMinutes: 360, reason: 'ok' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(resolveDispute(deps, ADMIN, matchId, { confirmedMinutes: 360 })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(resolveDispute(deps, ADMIN, matchId, { reason: 'ok' })).rejects.toMatchObject({ code: 'VALIDATION' });
    const p = await resolveDispute(deps, ADMIN, matchId, { confirmedMinutes: 480, reason: 'Registro de entrada confirma 8 h' }); // beyond the owner window
    expect(p).toMatchObject({ status: 'SUCCEEDED', confirmedMinutes: 480, payCents: 14400, disputedAt: null });
    expect(p.disputeResolvedAt).not.toBeNull();
    await expect(resolveDispute(deps, ADMIN, matchId, { confirmedMinutes: 1, reason: 'again' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(stripe.charges).toHaveLength(1);
  });

  it('a dispute after confirmation is recorded and alerted; resolving it only closes it (no money moves)', async () => {
    const matchId = await completed();
    await confirmPayment(deps, owner(), matchId, { confirmedMinutes: 240, adjustmentReason: 'salió temprano' });
    const p = await openDispute(deps, worker(), matchId, { reason: 'No salí temprano' });
    expect(p.status).toBe('SUCCEEDED');
    const closed = await resolveDispute(deps, ADMIN, matchId, { reason: 'Pago manual de la diferencia' });
    expect(closed).toMatchObject({ disputedAt: null, confirmedMinutes: 240 });
    expect(stripe.charges).toHaveLength(1);
  });

  it('write-off (P9): FAILED only, admin only, L6, no more retries, ledger still balanced', async () => {
    stripe.nextCharge = 'declined';
    const matchId = await completed();
    const failed = await confirmPayment(deps, owner(), matchId, {});
    expect(failed.status).toBe('FAILED');
    await expect(writeOff(deps, owner(), matchId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const p = await writeOff(deps, ADMIN, matchId);
    expect(p.writtenOffAt).not.toBeNull();
    expect(await writeOff(deps, ADMIN, matchId)).toMatchObject({ id: p.id }); // repeat: no second L6
    const b = await balances(t.prisma, p.id);
    expect(b).toMatchObject({ RESTAURANT_RECEIVABLE: 0, PLATFORM_LOSS: 9000, WORKER_PAYABLE: 0 });
    expect(Object.values(b).reduce((x, y) => x + y, 0)).toBe(0);
    stripe.nextCharge = 'succeeded';
    expect(await retryFailedCharges(deps, R)).toBe(0);
    const ok = await completed();
    stripe.nextCharge = 'succeeded';
    await confirmPayment(deps, owner(), ok, {});
    await expect(writeOff(deps, ADMIN, ok)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('ledger audit: every reachable state matches its expected balances; a tampered ledger raises LEDGER_MISMATCH', async () => {
    const ids: string[] = [];
    // SUCCEEDED + paid
    ids.push((await confirmPayment(deps, owner(), await completed(), {})).id);
    // FAILED + paid by the platform
    stripe.nextCharge = 'declined';
    ids.push((await confirmPayment(deps, owner(), await completed(), {})).id);
    // FAILED + written off
    const wo = await completed();
    await confirmPayment(deps, owner(), wo, {});
    ids.push((await writeOff(deps, ADMIN, wo)).id);
    // REQUIRES_ACTION
    stripe.nextCharge = 'requires_action';
    ids.push((await confirmPayment(deps, owner(), await completed(), {})).id);
    // SUCCEEDED, payouts held
    stripe.nextCharge = 'succeeded';
    await t.prisma.connectedAccount.update({ where: { userId: W }, data: { payoutsEnabled: false } });
    ids.push((await confirmPayment(deps, owner(), await completed(), {})).id);
    await t.prisma.connectedAccount.update({ where: { userId: W }, data: { payoutsEnabled: true } });
    // REFUNDED
    const rf = await confirmPayment(deps, owner(), await completed(), {});
    await applyRefund(deps, rf.stripePaymentIntentId!, 9000);
    ids.push(rf.id);
    // CANCELLED
    ids.push((await confirmPayment(deps, owner(), await completed(), { confirmedMinutes: 240, adjustmentReason: 'x' })).id);

    for (const id of ids) {
      const p = await t.prisma.payment.findUniqueOrThrow({ where: { id } });
      expect(ledgerMatches(await balances(t.prisma, id), expectedBalances(p)), `${p.status} ${id}`).toBe(true);
    }
    expect(await auditLedgers(deps)).toBe(0);

    // Tamper: a balanced but wrong posting (cash moved to loss) is still caught by the state check.
    await t.prisma.$transaction((tx) =>
      tx.ledgerEntry.createMany({
        data: [
          { paymentId: ids[0]!, account: 'PLATFORM_LOSS', debit: 100, credit: 0, memo: 'tamper' },
          { paymentId: ids[0]!, account: 'PLATFORM_CASH', debit: 0, credit: 100, memo: 'tamper' },
        ],
      }),
    );
    expect(await auditLedgers(deps)).toBe(1);
    expect(await alerts(ids[0]!)).toContain('LEDGER_MISMATCH');
  });

  it('reconcile raises AMOUNT_MISMATCH when Stripe disagrees on the amount', async () => {
    stripe.nextCharge = 'requires_action';
    const p = await confirmPayment(deps, owner(), await completed(), {});
    stripe.setIntent(p.stripePaymentIntentId!, { amountCents: 9999 });
    expect((await reconcile(deps)).mismatches).toBe(1);
    expect(await alerts(p.id)).toContain('AMOUNT_MISMATCH');
  });

  it('a chargeback (charge.dispute.created) raises CHARGEBACK; unknown intents are ignored', async () => {
    const p = await confirmPayment(deps, owner(), await completed(), {});
    expect(await applyPlatformEvent(deps, { id: `evt_${randomUUID()}`, type: 'charge.dispute.created', data: { object: { payment_intent: p.stripePaymentIntentId } } })).toBe('applied');
    expect(await alerts(p.id)).toContain('CHARGEBACK');
    expect(await applyPlatformEvent(deps, { id: `evt_${randomUUID()}`, type: 'charge.dispute.created', data: { object: { payment_intent: 'pi_unknown' } } })).toBe('ignored');
  });
});
