// Disputes, admin resolution, write-offs and alerts (T805, docs/payments.md §5.3, P9).
//
// Either side may dispute within PAY_DISPUTE_WINDOW_HOURS of the shift end. Before confirmation a dispute stops
// auto-confirm until an admin resolves it with the hours to pay. After confirmation it is recorded and raises an
// alert for manual handling (no automatic top-up or clawback in M8). Admin actions need the `payments:admin` scope,
// which no issuer mints yet (a platform-admin role in Core is a recorded follow-up); refunds are done in the
// Stripe Dashboard and applied by the charge.refunded webhook.
import { DisputeBody } from '@mesero/contracts';
import type { Payment } from '../../generated/prisma/client';
import { paymentsTx } from '../../lib/tx';
import { raiseAlert } from './alerts';
import { PaymentsError, parseInput } from '../../server/errors';
import { balances, post } from '../ledger/ledger';
import { charge, confirmWith, type PaymentActor, type PaymentDeps } from './payments';

const OPEN_FOR_DISPUTE = ['PENDING', 'REQUIRES_ACTION', 'SUCCEEDED', 'FAILED'] as const;

/** POST /payments/{matchId}/dispute — the worker, or the restaurant (tenant + payments:write). Others: 404. */
export async function openDispute(
  deps: PaymentDeps & { disputeWindowHours: number },
  actor: PaymentActor,
  matchId: string,
  input: unknown,
): Promise<Payment> {
  const body = parseInput(DisputeBody, input);
  const p = await deps.prisma.payment.findUnique({ where: { matchId } });
  const isWorker = !!p && actor.userId === p.workerUserId;
  const isRestaurant = !!p && actor.tenantId === p.restaurantId && actor.scopes.includes('payments:write');
  if (!p || !(isWorker || isRestaurant)) throw new PaymentsError('NOT_FOUND');
  if (p.disputedAt) return p; // already open: same outcome
  const closesAt = p.shiftEndAt.getTime() + deps.disputeWindowHours * 3_600_000;
  if (deps.now().getTime() > closesAt) throw new PaymentsError('CONFLICT', 'the dispute window has closed');
  if (!(OPEN_FOR_DISPUTE as readonly string[]).includes(p.status)) throw new PaymentsError('CONFLICT', `payment is ${p.status}`);
  return paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({
      where: { id: p.id, disputedAt: null },
      data: { disputedAt: deps.now(), disputedBy: actor.userId, disputeReason: body.reason, disputeResolvedAt: null, version: { increment: 1 } },
    });
    const after = await tx.payment.findUniqueOrThrow({ where: { id: p.id } });
    if (r.count === 1) await raiseAlert(tx, 'DISPUTE_OPENED', after);
    return after;
  });
}

function requireAdmin(actor: PaymentActor): void {
  if (!actor.scopes.includes('payments:admin')) throw new PaymentsError('FORBIDDEN');
}

/**
 * Admin: closes an open dispute. Not yet confirmed → confirmed with the admin's minutes (no adjustment window, a
 * reason is required) and charged (D2 → P2/P3). Already confirmed → only closed; any money correction is manual.
 */
export async function resolveDispute(
  deps: PaymentDeps,
  actor: PaymentActor,
  matchId: string,
  input: { confirmedMinutes?: unknown; reason?: unknown },
): Promise<Payment> {
  requireAdmin(actor);
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  const minutes = input.confirmedMinutes;
  if (!reason) throw new PaymentsError('VALIDATION', 'a reason is required', { reason: 'required' });
  const p = await deps.prisma.payment.findUnique({ where: { matchId } });
  if (!p) throw new PaymentsError('NOT_FOUND');
  if (!p.disputedAt) throw new PaymentsError('CONFLICT', 'no open dispute');
  if (!p.confirmedAt && (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 0 || minutes > 1440)) {
    throw new PaymentsError('VALIDATION', 'confirmedMinutes is required', { confirmedMinutes: 'integer 0..1440' });
  }
  const r = await deps.prisma.payment.updateMany({
    where: { id: p.id, version: p.version, disputedAt: { not: null } },
    data: { disputedAt: null, disputeResolvedAt: deps.now(), version: { increment: 1 } },
  });
  if (r.count !== 1) throw new PaymentsError('CONFLICT', 'payment changed; reload');
  const reopened = await deps.prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
  if (reopened.confirmedAt) return reopened;
  const confirmed = await confirmWith(deps, reopened, minutes as number, reason, true);
  return charge(deps, confirmed.id);
}

/** Admin P9: stop collecting a FAILED charge. L6; status stays FAILED; no more retries; the posting hold stays. */
export async function writeOff(deps: PaymentDeps, actor: PaymentActor, matchId: string): Promise<Payment> {
  requireAdmin(actor);
  const p = await deps.prisma.payment.findUnique({ where: { matchId } });
  if (!p) throw new PaymentsError('NOT_FOUND');
  if (p.writtenOffAt) return p;
  if (p.status !== 'FAILED' || !p.totalChargeCents) throw new PaymentsError('CONFLICT', `payment is ${p.status}`);
  return paymentsTx(deps.prisma, async (tx) => {
    const r = await tx.payment.updateMany({
      where: { id: p.id, status: 'FAILED', writtenOffAt: null },
      data: { writtenOffAt: deps.now(), version: { increment: 1 } },
    });
    if (r.count === 1) {
      await post(tx, p.id, 'L6 write-off', [
        { account: 'PLATFORM_LOSS', debit: p.totalChargeCents! },
        { account: 'RESTAURANT_RECEIVABLE', credit: p.totalChargeCents! },
      ]);
    }
    return tx.payment.findUniqueOrThrow({ where: { id: p.id } });
  });
}

/** What the ledger of a payment must hold for its current state (docs/payments.md §6), debit − credit per account. */
export function expectedBalances(p: Payment): Record<string, number> {
  if (!p.confirmedAt || p.status === 'CANCELLED' || !p.totalChargeCents) return {};
  const T = p.totalChargeCents;
  const P = p.payCents ?? 0;
  const F = p.feeCents ?? 0;
  const S = p.stripeFeeCents ?? 0;
  const paid = p.stripeTransferId !== null;
  const collected = p.status === 'SUCCEEDED' || p.status === 'REFUNDED';
  const refunded = p.status === 'REFUNDED';
  const writtenOff = p.writtenOffAt !== null;
  return {
    RESTAURANT_RECEIVABLE: collected || writtenOff ? 0 : T,
    WORKER_PAYABLE: paid ? 0 : -P,
    PLATFORM_FEE: refunded ? 0 : -F,
    PLATFORM_CASH: (collected ? T : 0) - S - (paid ? P : 0) - (refunded ? T : 0),
    STRIPE_FEES: S,
    PLATFORM_LOSS: (refunded ? P : 0) + (writtenOff ? T : 0),
  };
}

/** True when every account matches the expectation (missing accounts count as 0). */
export function ledgerMatches(actual: Record<string, number>, expected: Record<string, number>): boolean {
  const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
  for (const k of keys) if ((actual[k] ?? 0) !== (expected[k] ?? 0)) return false;
  return true;
}

/**
 * Reconciliation (daily): compares each recently confirmed payment's ledger with what its state requires and raises
 * LEDGER_MISMATCH for any difference. Read-only apart from the alert.
 */
export async function auditLedgers(deps: Pick<PaymentDeps, 'prisma' | 'now'>, days = 30, limit = 500): Promise<number> {
  const since = new Date(deps.now().getTime() - days * 86_400_000);
  const rows = await deps.prisma.payment.findMany({ where: { confirmedAt: { gte: since } }, orderBy: { confirmedAt: 'desc' }, take: limit });
  let mismatches = 0;
  for (const p of rows) {
    if (ledgerMatches(await balances(deps.prisma, p.id), expectedBalances(p))) continue;
    mismatches++;
    await paymentsTx(deps.prisma, (tx) => raiseAlert(tx, 'LEDGER_MISMATCH', p));
  }
  return mismatches;
}
