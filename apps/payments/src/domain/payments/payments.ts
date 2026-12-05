// The payment flow (T803). docs/payments.md §5 (transitions P1–P10, T1–T4) and §6 (postings L1–L6).
//
// Every step is a guarded conditional update (status/version/null checks in the WHERE clause), so a retried
// request, a duplicate webhook or two concurrent cron runs can never charge, post or pay twice. Stripe calls use
// fixed idempotency keys, so repeating one returns the same object. Stripe is called OUTSIDE database
// transactions; its result is then applied by applyIntent(), which is also what webhooks and reconciliation use.
import { enqueue, prismaTx } from '@mesero/events';
import { ConfirmPaymentBody, type PaymentDto } from '@mesero/contracts';
import { quote, type FeeConfig } from '@mesero/pricing';
import type { Payment, PrismaClient } from '../../generated/prisma/client';
import { stripeIdempotencyKey } from '../../lib/stripe';
import { paymentsTx, type PaymentsTx } from '../../lib/tx';
import { PaymentsError, parseInput } from '../../server/errors';
import { post } from '../ledger/ledger';
import { raiseAlert } from './alerts';
import { GatewayUnavailableError, TransferRejectedError, type IntentResult, type PaymentsGateway } from './gateway';

export interface PaymentDeps {
  prisma: PrismaClient;
  stripe: PaymentsGateway;
  fee: FeeConfig;
  adjustMaxMinutes: number;
  autoConfirmHours: number;
  now: () => Date;
  /** PAY_TRANSFER_ALERT_ATTEMPTS: Stripe rejections of one transfer before TRANSFER_REJECTED is raised. Default 3. */
  transferAlertAttempts?: number;
}

export const DEFAULT_TRANSFER_ALERT_ATTEMPTS = 3;

export interface PaymentActor {
  userId: string;
  tenantId: string | undefined;
  scopes: readonly string[];
}

/** How long an off-session authentication may wait before the charge counts as failed (P5 → P6). */
export const REQUIRES_ACTION_TIMEOUT_MS = 24 * 3_600_000;

export function toPaymentDto(p: Payment): PaymentDto {
  return {
    matchId: p.matchId,
    status: p.status,
    hourlyRateCents: p.hourlyRateCents,
    scheduledMinutes: p.scheduledMinutes,
    confirmedMinutes: p.confirmedMinutes,
    payCents: p.payCents,
    feeCents: p.feeCents,
    totalChargeCents: p.totalChargeCents,
    failureCode: p.failureCode,
    confirmedAt: p.confirmedAt?.toISOString() ?? null,
  };
}

// ── P1: a completed match becomes a payment ─────────────────────────────────────────────────────────

export interface CompletedMatch {
  matchId: string;
  restaurantId: string;
  workerUserId: string;
  hourlyRateCents: number;
  scheduledMinutes: number;
  confirmedMinutes: number;
  restaurantName?: string;
  reason?: string;
  endAt?: string;
}

/**
 * Pago automático (T1105): whether this new payment is auto-paid, from the restaurant's setting at this moment. Only
 * the create branch of createFromMatch calls it: changing the setting never changes an existing payment.
 */
export async function autoPaidAtCreation(tx: PaymentsTx, restaurantId: string, workerUserId: string): Promise<boolean> {
  const setting = await tx.autoPaySetting.findUnique({ where: { restaurantId } });
  if (!setting || setting.mode === 'OFF') return false;
  if (setting.mode === 'ALL') return true;
  const chosen = await tx.autoPayWorker.findUnique({ where: { restaurantId_workerUserId: { restaurantId, workerUserId } } });
  return chosen !== null;
}

/** Inside the event consumer's transaction. A second event for the same match changes nothing. */
export async function createFromMatch(tx: PaymentsTx, deps: Pick<PaymentDeps, 'autoConfirmHours' | 'now'>, m: CompletedMatch): Promise<void> {
  const end = m.endAt ? new Date(m.endAt) : deps.now();
  const autoPaid = await autoPaidAtCreation(tx, m.restaurantId, m.workerUserId);
  await tx.payment.upsert({
    where: { matchId: m.matchId },
    update: {},
    create: {
      matchId: m.matchId,
      restaurantId: m.restaurantId,
      workerUserId: m.workerUserId,
      restaurantName: m.restaurantName ?? null,
      hourlyRateCents: m.hourlyRateCents,
      scheduledMinutes: m.scheduledMinutes,
      proposedMinutes: m.confirmedMinutes,
      adjustmentReason: m.reason ?? null,
      shiftEndAt: end,
      autoConfirmAt: new Date(end.getTime() + deps.autoConfirmHours * 3_600_000),
      autoPaid,
    },
  });
}

// ── P2/P3: confirmation ─────────────────────────────────────────────────────────────────────────────

function minutesFor(deps: PaymentDeps, p: Payment, requested: number | undefined, reason: string | undefined, admin = false) {
  const minutes = requested ?? p.proposedMinutes ?? p.scheduledMinutes;
  const adjusted = minutes !== p.scheduledMinutes;
  if (adjusted && !admin && Math.abs(minutes - p.scheduledMinutes) > deps.adjustMaxMinutes) {
    throw new PaymentsError('VALIDATION', 'confirmed minutes are too far from the scheduled shift', {
      confirmedMinutes: `within ${deps.adjustMaxMinutes} minutes of ${p.scheduledMinutes}`,
    });
  }
  const why = reason ?? (requested === undefined ? (p.adjustmentReason ?? undefined) : undefined);
  if (adjusted && !why) throw new PaymentsError('VALIDATION', 'a reason is required', { adjustmentReason: 'required' });
  return { minutes, reason: adjusted ? why! : null };
}

/** Fixes the hours and amounts and posts L1 (or cancels for 0 minutes). Idempotent: a confirmed payment is returned as is. */
export async function confirmWith(
  deps: PaymentDeps,
  p: Payment,
  requested: number | undefined,
  reason: string | undefined,
  admin = false,
): Promise<Payment> {
  if (p.confirmedAt) return p;
  if (p.status !== 'PENDING') throw new PaymentsError('CONFLICT', `payment is ${p.status}`);
  if (p.disputedAt) throw new PaymentsError('CONFLICT', 'payment is disputed');
  const { minutes, reason: why } = minutesFor(deps, p, requested, reason, admin);
  const q = quote({ hourlyRateCents: p.hourlyRateCents, minutes, fee: deps.fee });
  const now = deps.now();
  return paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({
      where: { id: p.id, version: p.version, confirmedAt: null, status: 'PENDING', disputedAt: null },
      data: {
        confirmedMinutes: minutes,
        adjustmentReason: why,
        payCents: q.payCents,
        feeCents: q.feeCents,
        totalChargeCents: q.totalChargeCents,
        confirmedAt: now,
        status: q.totalChargeCents === 0 ? 'CANCELLED' : 'PENDING',
        version: { increment: 1 },
      },
    });
    if (r.count !== 1) {
      const current = await tx.payment.findUniqueOrThrow({ where: { id: p.id } });
      if (current.confirmedAt) return current; // confirmed concurrently: same outcome
      throw new PaymentsError('CONFLICT', 'payment changed; reload');
    }
    if (q.totalChargeCents > 0) {
      await post(tx, p.id, 'L1 accrue', [
        { account: 'RESTAURANT_RECEIVABLE', debit: q.totalChargeCents },
        { account: 'WORKER_PAYABLE', credit: q.payCents },
        { account: 'PLATFORM_FEE', credit: q.feeCents },
      ]);
    }
    return tx.payment.findUniqueOrThrow({ where: { id: p.id } });
  });
}

/** POST /payments/{matchId}/confirm: the restaurant's owner or manager (token tenant + payments:write). */
export async function confirmPayment(deps: PaymentDeps, actor: PaymentActor, matchId: string, input: unknown): Promise<Payment> {
  const body = parseInput(ConfirmPaymentBody, input ?? {});
  const p = await deps.prisma.payment.findUnique({ where: { matchId } });
  if (!p || actor.tenantId !== p.restaurantId || !actor.scopes.includes('payments:write')) throw new PaymentsError('NOT_FOUND');
  return confirmAndCharge(deps, p, body.confirmedMinutes, body.adjustmentReason);
}

/**
 * THE charging path (P2 then P4–P8): fix the hours, then charge off-session. confirmPayment (the owner's button),
 * autoConfirm (the cron) and the Pago automático path (auto-pay.ts) all go through here; nothing else calls charge()
 * after a confirmation.
 */
export async function confirmAndCharge(deps: PaymentDeps, p: Payment, requested: number | undefined, reason: string | undefined): Promise<Payment> {
  const confirmed = await confirmWith(deps, p, requested, reason);
  return charge(deps, confirmed.id);
}

/** Cron: P2 for undisputed payments past autoConfirmAt, with the restaurant's proposed hours. */
export async function autoConfirm(deps: PaymentDeps, limit = 100): Promise<{ confirmed: number; skipped: number }> {
  const due = await deps.prisma.payment.findMany({
    where: { status: 'PENDING', confirmedAt: null, disputedAt: null, autoConfirmAt: { lte: deps.now() } },
    orderBy: { autoConfirmAt: 'asc' },
    take: limit,
  });
  let confirmed = 0;
  let skipped = 0;
  for (const p of due) {
    try {
      await confirmAndCharge(deps, p, undefined, undefined);
      confirmed++;
    } catch (e) {
      // Out-of-bounds proposals need a person (or an admin) to confirm; they stay PENDING.
      if (e instanceof PaymentsError && (e.code === 'VALIDATION' || e.code === 'CONFLICT')) skipped++;
      else throw e;
    }
  }
  return { confirmed, skipped };
}

// ── Charge (P4–P8) ──────────────────────────────────────────────────────────────────────────────────

/**
 * Charges a confirmed payment off-session. No saved payment method → FAILED (NO_PAYMENT_METHOD). Stripe
 * unreachable → left as is; reconciliation retries with the same idempotency key.
 */
export async function charge(deps: PaymentDeps, paymentId: string): Promise<Payment> {
  const p = await deps.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (!p.confirmedAt || p.status !== 'PENDING' || p.stripePaymentIntentId || !p.totalChargeCents) return p;
  const customer = await deps.prisma.customerRef.findUnique({ where: { restaurantId: p.restaurantId } });
  if (!customer?.defaultPaymentMethodId) {
    await fail(deps, p.id, null, 'NO_PAYMENT_METHOD');
    return settleTransfer(deps, p.id);
  }
  let intent: IntentResult;
  try {
    intent = await deps.stripe.createCharge(
      { amountCents: p.totalChargeCents, customerId: customer.stripeCustomerId, paymentMethodId: customer.defaultPaymentMethodId, paymentId: p.id, matchId: p.matchId },
      stripeIdempotencyKey('charge', p.id, p.chargeAttempt),
    );
  } catch (e) {
    if (e instanceof GatewayUnavailableError) return p;
    throw e;
  }
  return applyIntent(deps, p.id, intent);
}

/** Applies a PaymentIntent's state to its payment (charge result, webhook, reconciliation). Never moves backwards. */
export async function applyIntent(deps: PaymentDeps, paymentId: string, intent: IntentResult): Promise<Payment> {
  await deps.prisma.payment.updateMany({ where: { id: paymentId, stripePaymentIntentId: null }, data: { stripePaymentIntentId: intent.id } });
  if (intent.status === 'succeeded') {
    await succeed(deps, paymentId, intent);
    await recordStripeFee(deps, paymentId);
  } else if (intent.status === 'requires_action') {
    await deps.prisma.payment.updateMany({
      where: { id: paymentId, status: 'PENDING', stripePaymentIntentId: intent.id },
      data: { status: 'REQUIRES_ACTION', version: { increment: 1 } },
    });
    return deps.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  } else if (intent.status === 'requires_payment_method' || intent.status === 'canceled') {
    await fail(deps, paymentId, intent.id, intent.failureCode ?? 'payment_failed');
  } else {
    return deps.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } }); // processing: wait for the webhook
  }
  return settleTransfer(deps, paymentId);
}

async function succeed(deps: PaymentDeps, paymentId: string, intent: IntentResult): Promise<void> {
  await paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({
      where: { id: paymentId, status: { in: ['PENDING', 'REQUIRES_ACTION', 'FAILED'] }, stripePaymentIntentId: intent.id },
      data: { status: 'SUCCEEDED', stripeChargeId: intent.chargeId, failureCode: null, version: { increment: 1 } },
    });
    if (r.count !== 1) return; // already applied, or an old intent
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    await post(tx, p.id, 'L2 collect', [
      { account: 'PLATFORM_CASH', debit: p.totalChargeCents! },
      { account: 'RESTAURANT_RECEIVABLE', credit: p.totalChargeCents! },
    ]);
    await enqueue(prismaTx(tx), {
      type: 'payments.charge.succeeded',
      aggregateId: p.id,
      aggregateVersion: p.version,
      tenantId: p.restaurantId,
      data: { matchId: p.matchId, restaurantId: p.restaurantId, cents: p.totalChargeCents! },
    });
  });
}

async function fail(deps: PaymentDeps, paymentId: string, intentId: string | null, code: string): Promise<void> {
  await paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({
      where: { id: paymentId, status: { in: ['PENDING', 'REQUIRES_ACTION'] }, ...(intentId ? { stripePaymentIntentId: intentId } : {}) },
      data: { status: 'FAILED', failureCode: code.slice(0, 100), version: { increment: 1 } },
    });
    if (r.count !== 1) return;
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    await enqueue(prismaTx(tx), {
      type: 'payments.charge.failed',
      aggregateId: p.id,
      aggregateVersion: p.version,
      tenantId: p.restaurantId,
      // cents is the whole charge (pay + fee); autoPaid and shiftEndAt let Notifications word the owner message (T1106).
      data: {
        matchId: p.matchId,
        restaurantId: p.restaurantId,
        cents: p.totalChargeCents ?? 0,
        autoPaid: p.autoPaid,
        shiftEndAt: p.shiftEndAt.toISOString(),
      },
    });
  });
}

/** L3: the platform bears Stripe's processing fee (T800 default). Posted once, when Stripe reports it. */
async function recordStripeFee(deps: PaymentDeps, paymentId: string): Promise<void> {
  const p = await deps.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (p.status !== 'SUCCEEDED' || p.stripeFeeCents !== null || !p.stripeChargeId) return;
  let fee: number | null;
  try {
    fee = await deps.stripe.chargeFee(p.stripeChargeId);
  } catch {
    return; // reconciliation retries
  }
  if (fee === null) return;
  await paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({ where: { id: p.id, stripeFeeCents: null }, data: { stripeFeeCents: fee } });
    if (r.count !== 1) return;
    await post(tx, p.id, 'L3 stripe fee', [
      { account: 'STRIPE_FEES', debit: fee },
      { account: 'PLATFORM_CASH', credit: fee },
    ]);
  });
}

// ── Transfer (T1–T4) ────────────────────────────────────────────────────────────────────────────────

/**
 * Pays the worker once the charge has settled either way: after SUCCEEDED from the charge, after FAILED from the
 * platform balance (T800 default: the worker is paid even if the restaurant's charge fails). Held while the
 * worker cannot receive transfers; reconciliation retries.
 *
 * Idempotency (T1303): the key is `mesero:transfer:<id>[:<transferAttempt>]`. An outage keeps the key (Stripe may
 * have made the transfer, so only the same key is safe). A Stripe rejection (e.g. balance_insufficient) is stored
 * by Stripe under the key for 24 h and would be replayed forever, so it bumps `transferAttempt`: the next try (the
 * next reconcile, after funds arrive or the restaurant's re-charge) sends a new key. A rejected key never created a
 * transfer, so the new key cannot pay twice. After PAY_TRANSFER_ALERT_ATTEMPTS rejections a person is alerted.
 */
export async function settleTransfer(deps: PaymentDeps, paymentId: string): Promise<Payment> {
  const p = await deps.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (p.stripeTransferId || !p.payCents || (p.status !== 'SUCCEEDED' && p.status !== 'FAILED')) return p;
  const account = await deps.prisma.connectedAccount.findUnique({ where: { userId: p.workerUserId } });
  if (!account?.payoutsEnabled) return p; // T3 held
  let transfer: { id: string };
  try {
    transfer = await deps.stripe.createTransfer(
      {
        amountCents: p.payCents,
        destinationAccountId: account.stripeAccountId,
        paymentId: p.id,
        sourceChargeId: p.status === 'SUCCEEDED' ? p.stripeChargeId : null,
      },
      stripeIdempotencyKey('transfer', p.id, p.transferAttempt),
    );
  } catch (e) {
    if (e instanceof GatewayUnavailableError) return p; // T4: retried by reconciliation with the same key
    if (e instanceof TransferRejectedError) return transferRejected(deps, p, e.code);
    throw e;
  }
  return paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({
      where: { id: p.id, stripeTransferId: null },
      data: { stripeTransferId: transfer.id, paidOutAt: deps.now(), version: { increment: 1 } },
    });
    const after = await tx.payment.findUniqueOrThrow({ where: { id: p.id } });
    if (r.count !== 1) return after;
    await post(tx, p.id, 'L4 pay out', [
      { account: 'WORKER_PAYABLE', debit: p.payCents! },
      { account: 'PLATFORM_CASH', credit: p.payCents! },
    ]);
    await enqueue(prismaTx(tx), {
      type: 'payments.payout.created',
      aggregateId: p.id,
      aggregateVersion: after.version,
      tenantId: p.restaurantId,
      data: { matchId: p.matchId, workerUserId: p.workerUserId, cents: p.payCents! },
    });
    return after;
  });
}

/** T4 after a Stripe rejection: still held (WORKER_PAYABLE open), next attempt key, alert once at the threshold. */
async function transferRejected(deps: PaymentDeps, p: Payment, code: string): Promise<Payment> {
  const threshold = deps.transferAlertAttempts ?? DEFAULT_TRANSFER_ALERT_ATTEMPTS;
  return paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({
      where: { id: p.id, stripeTransferId: null, transferAttempt: p.transferAttempt },
      data: { transferAttempt: { increment: 1 }, version: { increment: 1 } },
    });
    const after = await tx.payment.findUniqueOrThrow({ where: { id: p.id } });
    if (r.count !== 1) return after; // a concurrent try already moved on
    // Stripe's code and our payment id only: no account id, no amount, no message.
    console.warn('[payments] transfer rejected', { code, paymentId: p.id, attempt: after.transferAttempt });
    if (after.transferAttempt === threshold) await raiseAlert(tx, 'TRANSFER_REJECTED', after);
    return after;
  });
}

// ── Refund (P10) ────────────────────────────────────────────────────────────────────────────────────

/** charge.refunded (full refunds only): SUCCEEDED → REFUNDED, L5. The worker's transfer stands (platform absorbs). */
export async function applyRefund(deps: PaymentDeps, intentId: string, refundedCents: number): Promise<'refunded' | 'ignored'> {
  return paymentsTx(deps.prisma, async (tx) => {
    const p = await tx.payment.findUnique({ where: { stripePaymentIntentId: intentId } });
    if (!p || p.status !== 'SUCCEEDED' || refundedCents < (p.totalChargeCents ?? 0)) return 'ignored';
    const r = await tx.payment.updateMany({ where: { id: p.id, status: 'SUCCEEDED' }, data: { status: 'REFUNDED', version: { increment: 1 } } });
    if (r.count !== 1) return 'ignored';
    await post(tx, p.id, 'L5 refund', [
      { account: 'PLATFORM_FEE', debit: p.feeCents ?? 0 },
      { account: 'PLATFORM_LOSS', debit: p.payCents ?? 0 },
      { account: 'PLATFORM_CASH', credit: p.totalChargeCents ?? 0 },
    ]);
    return 'refunded';
  });
}

// ── Reconciliation ──────────────────────────────────────────────────────────────────────────────────

export interface ReconcileSummary {
  charged: number;
  refreshed: number;
  timedOut: number;
  transferred: number;
  mismatches: number;
}

/**
 * Daily: finishes anything a crash or an outage left half done, and compares amounts with Stripe. Every action
 * goes through the same guarded steps (and idempotency keys) as the normal path, so it is safe to repeat.
 */
export async function reconcile(deps: PaymentDeps, limit = 200): Promise<ReconcileSummary> {
  const s: ReconcileSummary = { charged: 0, refreshed: 0, timedOut: 0, transferred: 0, mismatches: 0 };
  const now = deps.now().getTime();

  const uncharged = await deps.prisma.payment.findMany({
    where: { status: 'PENDING', confirmedAt: { not: null }, stripePaymentIntentId: null },
    take: limit,
  });
  for (const p of uncharged) {
    const after = await charge(deps, p.id);
    if (after.stripePaymentIntentId || after.status !== 'PENDING') s.charged++;
  }

  const open = await deps.prisma.payment.findMany({
    where: { status: { in: ['PENDING', 'REQUIRES_ACTION', 'SUCCEEDED'] }, stripePaymentIntentId: { not: null } },
    take: limit,
  });
  for (const p of open) {
    let intent: IntentResult;
    try {
      intent = await deps.stripe.retrieveIntent(p.stripePaymentIntentId!);
    } catch {
      continue;
    }
    if (intent.amountCents !== p.totalChargeCents) {
      s.mismatches++;
      await paymentsTx(deps.prisma, (tx) => raiseAlert(tx, 'AMOUNT_MISMATCH', p));
    }
    if (p.status === 'SUCCEEDED') continue;
    if (p.status === 'REQUIRES_ACTION' && intent.status === 'requires_action' && p.confirmedAt && now - p.confirmedAt.getTime() > REQUIRES_ACTION_TIMEOUT_MS) {
      await fail(deps, p.id, intent.id, 'AUTHENTICATION_TIMEOUT');
      await settleTransfer(deps, p.id);
      s.timedOut++;
      continue;
    }
    await applyIntent(deps, p.id, intent);
    s.refreshed++;
  }

  const unpaid = await deps.prisma.payment.findMany({
    where: { status: { in: ['SUCCEEDED', 'FAILED'] }, stripeTransferId: null, payCents: { gt: 0 } },
    take: limit,
  });
  for (const p of unpaid) {
    const after = await settleTransfer(deps, p.id);
    if (after.stripeTransferId) s.transferred++;
  }
  const feeless = await deps.prisma.payment.findMany({ where: { status: 'SUCCEEDED', stripeFeeCents: null }, take: limit });
  for (const p of feeless) await recordStripeFee(deps, p.id);
  return s;
}
