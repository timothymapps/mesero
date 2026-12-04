'use server';
// Restaurant payment actions (T804). The actor is the session user and the membership is resolved again here:
// a restaurantId from the form is never trusted. Card data never reaches this file: the card is entered only in
// Stripe's PaymentElement, and this module only handles the SetupIntent id and the clientSecret. Results carry codes
// only; the client maps them to Spanish copy. Service text and stack traces are dropped here.
import { PutAutoPayBody } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { payments, restaurantContext, ServiceError, type CallContext } from 'server/clients';
import { workerShiftCounts } from './autoPayWorkers';

const MANAGER_ROLES = ['OWNER', 'MANAGER'] as const;
const OWNER_ROLES = ['OWNER'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SETUP_INTENT_ID = /^seti_[A-Za-z0-9_]{1,200}$/;
const MAX_MINUTES = 1440;
const MAX_REASON = 500;

export type PaymentCode =
  | 'VALIDATION'
  | 'REASON_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'NOT_CONFIRMABLE'
  | 'NOT_SAVED'
  | 'UNAVAILABLE';

export type CardSetupResult = { ok: true; clientSecret: string } | { ok: false; code: PaymentCode };
export type CardSaveResult = { ok: true } | { ok: false; code: PaymentCode };
export type ConfirmHoursResult = { ok: true } | { ok: false; code: PaymentCode };
/** PAYMENT_METHOD_REQUIRED: Payments refused ALL or SELECTED because the restaurant has no saved card (422). */
export type AutoPayCode = PaymentCode | 'PAYMENT_METHOD_REQUIRED';
export type AutoPayResult = { ok: true } | { ok: false; code: AutoPayCode };

function codeOf(e: unknown): PaymentCode {
  if (e instanceof ServiceError && e.code === 'NOT_FOUND') return 'NOT_FOUND';
  if (e instanceof ServiceError && e.code === 'CONFLICT') return 'NOT_CONFIRMABLE';
  return 'UNAVAILABLE';
}

/** The signed-in caller's context for `restaurantId`, or null when they are not an active owner or manager there. */
async function managerContext(restaurantId: string): Promise<CallContext | null> {
  const user = await requireUser();
  try {
    const { membership } = await requireMembership(restaurantId, MANAGER_ROLES);
    return restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  } catch (e) {
    if (e instanceof AuthzError) return null;
    throw e;
  }
}

/** Starts a new card setup for the restaurant: returns the clientSecret for Stripe Elements. */
export async function startCardSetupAction(restaurantId: string): Promise<CardSetupResult> {
  if (typeof restaurantId !== 'string' || !UUID.test(restaurantId)) return { ok: false, code: 'VALIDATION' };
  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    const { clientSecret } = await payments().setupPaymentMethod(ctx);
    return { ok: true, clientSecret };
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
}

/** After Elements confirmed the setup, Payments re-reads it from Stripe and saves the card if it belongs here. */
export async function finishCardSetupAction(restaurantId: string, setupIntentId: string): Promise<CardSaveResult> {
  if (typeof restaurantId !== 'string' || !UUID.test(restaurantId)) return { ok: false, code: 'VALIDATION' };
  if (typeof setupIntentId !== 'string' || !SETUP_INTENT_ID.test(setupIntentId)) return { ok: false, code: 'VALIDATION' };
  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    const { saved } = await payments().confirmPaymentMethod(ctx, setupIntentId);
    if (!saved) return { ok: false, code: 'NOT_SAVED' };
    return { ok: true };
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
}

/**
 * Confirms the worked hours of one PENDING payment. The form sends hours and minutes; the proposed hours are read
 * from Payments again, so "changed" is decided on the server. Unchanged hours send no confirmedMinutes at all.
 */
export async function confirmHoursAction(restaurantId: string, matchId: string, formData: FormData): Promise<ConfirmHoursResult> {
  if (typeof restaurantId !== 'string' || !UUID.test(restaurantId)) return { ok: false, code: 'VALIDATION' };
  if (typeof matchId !== 'string' || !UUID.test(matchId)) return { ok: false, code: 'VALIDATION' };

  const hours = wholeNumber(formData.get('hours'), 0, 24);
  const minutes = wholeNumber(formData.get('minutes'), 0, 59);
  if (hours === null || minutes === null) return { ok: false, code: 'VALIDATION' };
  const confirmedMinutes = hours * 60 + minutes;
  if (confirmedMinutes > MAX_MINUTES) return { ok: false, code: 'VALIDATION' };

  const reasonRaw = formData.get('reason');
  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim() : '';
  if (reason.length > MAX_REASON) return { ok: false, code: 'VALIDATION' };

  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };

  let proposed: number;
  try {
    const { items } = await payments().charges(ctx, restaurantId);
    const item = items.find((i) => i.matchId === matchId);
    if (!item) return { ok: false, code: 'NOT_FOUND' };
    if (item.status !== 'PENDING' || item.confirmedAt !== null || item.disputed) return { ok: false, code: 'NOT_CONFIRMABLE' };
    proposed = item.proposedMinutes ?? item.scheduledMinutes;
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }

  if (confirmedMinutes === proposed) {
    try {
      await payments().confirmPayment(ctx, matchId, {});
      return { ok: true };
    } catch (e) {
      return { ok: false, code: codeOf(e) };
    }
  }

  if (reason === '') return { ok: false, code: 'REASON_REQUIRED' };
  try {
    await payments().confirmPayment(ctx, matchId, { confirmedMinutes, adjustmentReason: reason });
    return { ok: true };
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
}

/**
 * Saves the Pago automático setting. Owner only: a manager gets FORBIDDEN before anything else is read. SELECTED ids
 * must be workers that have charges at this restaurant (the same list the checklist shows); anything else is refused
 * here, before Payments is called. Payments checks the saved card itself and answers 422 when there is none.
 */
export async function setAutoPayAction(restaurantId: string, input: unknown): Promise<AutoPayResult> {
  const user = await requireUser();
  if (typeof restaurantId !== 'string' || !UUID.test(restaurantId)) return { ok: false, code: 'VALIDATION' };
  const parsed = PutAutoPayBody.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'VALIDATION' };
  const body = parsed.data;
  if (body.workerUserIds?.some((id) => !UUID.test(id))) return { ok: false, code: 'VALIDATION' };

  let ctx: CallContext;
  try {
    const { membership } = await requireMembership(restaurantId, OWNER_ROLES);
    ctx = restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  } catch (e) {
    if (e instanceof AuthzError) return { ok: false, code: 'FORBIDDEN' };
    throw e;
  }

  if (body.mode === 'SELECTED') {
    let allowed: Set<string>;
    try {
      const { items } = await payments().charges(ctx, restaurantId);
      allowed = new Set(workerShiftCounts(items).keys());
    } catch (e) {
      return { ok: false, code: codeOf(e) };
    }
    if ((body.workerUserIds ?? []).some((id) => !allowed.has(id))) return { ok: false, code: 'VALIDATION' };
  }

  try {
    await payments().setAutoPay(ctx, restaurantId, body);
    return { ok: true };
  } catch (e) {
    if (e instanceof ServiceError && e.status === 422 && e.fields?.paymentMethod !== undefined) {
      return { ok: false, code: 'PAYMENT_METHOD_REQUIRED' };
    }
    return { ok: false, code: codeOf(e) };
  }
}

function wholeNumber(raw: FormDataEntryValue | null, min: number, max: number): number | null {
  if (typeof raw !== 'string' || !/^\d{1,3}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}
