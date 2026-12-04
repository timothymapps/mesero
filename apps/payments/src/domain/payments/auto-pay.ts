// Pago automático (T1105). The restaurant's OWNER chooses who is paid automatically (OFF | ALL | SELECTED). When a
// match completes for an auto-paid worker, its payment is confirmed with the proposed hours and charged through
// confirmAndCharge, the same path as the owner's "Confirmar horas" button. The setting is read once, when the payment
// is created (autoPaidAtCreation); changing it never changes existing payments.
import { PutAutoPayBody, type AutoPaySettingDto } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { paymentsTx } from '../../lib/tx';
import { PaymentsError, parseInput } from '../../server/errors';
import { confirmAndCharge, type PaymentActor, type PaymentDeps } from './payments';

/** Workers in SELECTED mode: capped like the other lists (charges and matches read at most 200 rows). */
const MAX_WORKERS = 500;

function requireTenant(actor: PaymentActor, restaurantId: string): void {
  if (actor.tenantId !== restaurantId) throw new PaymentsError('FORBIDDEN_TENANT');
}

async function readSetting(prisma: PrismaClient, restaurantId: string): Promise<AutoPaySettingDto> {
  const [setting, workers, customer] = await Promise.all([
    prisma.autoPaySetting.findUnique({ where: { restaurantId } }),
    prisma.autoPayWorker.findMany({ where: { restaurantId }, orderBy: { addedAt: 'asc' }, take: MAX_WORKERS }),
    prisma.customerRef.findUnique({ where: { restaurantId } }),
  ]);
  return {
    mode: setting?.mode ?? 'OFF',
    workerUserIds: workers.map((w) => w.workerUserId),
    hasPaymentMethod: Boolean(customer?.defaultPaymentMethodId),
    updatedAt: setting?.updatedAt.toISOString() ?? null,
  };
}

/** GET /auto-pay?restaurantId: the setting (OFF when never saved). The token's tenant must be that restaurant. */
export async function getAutoPay(prisma: PrismaClient, actor: PaymentActor, restaurantId: string): Promise<AutoPaySettingDto> {
  requireTenant(actor, restaurantId);
  if (!actor.scopes.includes('payments:read')) throw new PaymentsError('FORBIDDEN');
  return readSetting(prisma, restaurantId);
}

/**
 * PUT /auto-pay?restaurantId: OWNER only (payments:autopay). ALL and SELECTED need a saved card, so an auto-paid
 * charge has something to charge (422, nothing saved). SELECTED workers must each have a payment at this restaurant.
 * Replaces the setting and the worker list in one transaction. Existing payments are never touched.
 */
export async function putAutoPay(prisma: PrismaClient, actor: PaymentActor, restaurantId: string, input: unknown): Promise<AutoPaySettingDto> {
  requireTenant(actor, restaurantId);
  if (!actor.scopes.includes('payments:autopay')) throw new PaymentsError('FORBIDDEN');
  const body = parseInput(PutAutoPayBody, input);
  const workerUserIds = body.mode === 'SELECTED' ? [...new Set(body.workerUserIds ?? [])] : [];

  if (body.mode !== 'OFF') {
    const customer = await prisma.customerRef.findUnique({ where: { restaurantId } });
    if (!customer?.defaultPaymentMethodId) {
      throw new PaymentsError('UNPROCESSABLE', 'a saved card is required to turn on automatic payment', { paymentMethod: 'required' });
    }
  }
  if (workerUserIds.length > 0) {
    const paid = await prisma.payment.findMany({
      where: { restaurantId, workerUserId: { in: workerUserIds } },
      distinct: ['workerUserId'],
      select: { workerUserId: true },
    });
    const known = new Set(paid.map((p) => p.workerUserId));
    if (workerUserIds.some((id) => !known.has(id))) {
      throw new PaymentsError('VALIDATION', 'workers must have a payment at this restaurant', { workerUserIds: 'unknown worker' });
    }
  }

  await paymentsTx(prisma, async (tx) => {
    await tx.autoPaySetting.upsert({
      where: { restaurantId },
      create: { restaurantId, mode: body.mode, updatedBy: actor.userId },
      update: { mode: body.mode, updatedBy: actor.userId },
    });
    await tx.autoPayWorker.deleteMany({ where: { restaurantId } });
    if (workerUserIds.length > 0) {
      await tx.autoPayWorker.createMany({ data: workerUserIds.map((workerUserId) => ({ restaurantId, workerUserId })) });
    }
  });
  return readSetting(prisma, restaurantId);
}

export interface AutoPayDeps {
  prisma: PrismaClient;
  /** Built only when a payment is auto-paid (Stripe needed); see ConsumerDeps. */
  flow: () => PaymentDeps;
}

/**
 * Runs after the match.completed consumer transaction has committed (never inside it, never before). Only a payment
 * that is auto-paid, PENDING, unconfirmed and not disputed is touched; anything else is 'skipped'.
 * VALIDATION or CONFLICT (hours outside the owner's window, a reason needed, a concurrent change) leaves it PENDING for
 * the owner, as auto-confirm does. Any other error is rethrown: the event route answers 500 and QStash redelivers.
 * The redelivery is a 'duplicate' and comes back here, so a failed charge is retried. Charging is idempotent
 * (mesero:charge:<id>[:attempt]), and a payment already confirmed is skipped and left to reconciliation.
 */
export async function autoPayCompleted(deps: AutoPayDeps, matchId: string): Promise<'charged' | 'left-pending' | 'skipped'> {
  const p = await deps.prisma.payment.findUnique({ where: { matchId } });
  if (!p || !p.autoPaid || p.status !== 'PENDING' || p.confirmedAt || p.disputedAt) return 'skipped';
  try {
    await confirmAndCharge(deps.flow(), p, undefined, undefined);
    return 'charged';
  } catch (e) {
    if (e instanceof PaymentsError && (e.code === 'VALIDATION' || e.code === 'CONFLICT')) return 'left-pending';
    throw e;
  }
}
