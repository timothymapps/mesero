// Spanish copy for offer, application and posting actions (T610). Pure: safe to import from client components.
// Actions return codes only; raw service text is never shown.
import type { MatchStatus, OfferDto, OfferMatchDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';

export type ResultKey = 'posted' | 'cancelled' | 'accepted' | 'declined' | 'applied' | 'offered';
export type ErrorScope = 'posting' | 'cancel' | 'ownerResponse' | 'workerResponse' | 'apply' | 'offer';

/** What a server action returned to its form. `matchStatus` is set when an accept created a match. */
export type ActionResult = { ok: true; key: ResultKey; matchStatus?: MatchStatus | null; matchReason?: string } | { ok: false; scope: ErrorScope; code: string } | null;

const T = esPR.offers;

/** Copy for a match after an accept. `matchReason` is only WORKER_BUSY when the service says so; otherwise the generic failure. */
export function matchMessage(status: MatchStatus, matchReason?: string): string | null {
  if (status === 'CONFIRMED') return T.match.CONFIRMED;
  if (status === 'RESERVING') return T.match.RESERVING;
  if (status === 'FAILED') return matchReason === 'WORKER_BUSY' ? T.match.FAILED_BUSY : T.match.FAILED;
  return null;
}

/**
 * The line for an offer or application whose match FAILED (T1301): WORKER_BUSY gets the specific copy for the
 * audience, any other reason the generic one. Null when there is no failed match, so the card keeps its status.
 * Only reason codes are read; nothing from the service is shown as text.
 */
export function assignFailureMessage(match: OfferMatchDto | null | undefined, audience: 'owner' | 'worker'): string | null {
  if (!match || match.status !== 'FAILED') return null;
  const copy = T.assign;
  if (match.failureReason === 'WORKER_BUSY') return copy[audience].WORKER_BUSY;
  return copy.generic;
}

/**
 * The status word for an offer or application (T1818): "No seleccionada" when it expired because someone else was
 * accepted for the gap, "Vencida" for a real expiry, the plain status otherwise.
 */
export function offerStatusLabel(offer: Pick<OfferDto, 'status' | 'filledElsewhere'>): string {
  if (offer.status === 'EXPIRED' && offer.filledElsewhere) return T.offerStatus.NOT_SELECTED;
  return T.offerStatus[offer.status];
}

export function postingErrorMessage(code: string): string {
  const copy = T.errors.posting;
  if (code === 'RATE_BELOW_MINIMUM') return copy.RATE_BELOW_MINIMUM;
  if (code === 'BEYOND_HORIZON') return copy.BEYOND_HORIZON;
  if (code === 'UNPROCESSABLE') return copy.UNPROCESSABLE;
  if (code === 'VALIDATION') return copy.VALIDATION;
  if (code === 'PAYMENT_REQUIRED') return copy.PAYMENT_REQUIRED;
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') return T.errors.forbidden;
  return copy.UNAVAILABLE;
}

/** True when a posting failed because of the restaurant's payment hold (402): the form links to Pagos. */
export function isPaymentHold(result: ActionResult): boolean {
  return result !== null && !result.ok && result.scope === 'posting' && result.code === 'PAYMENT_REQUIRED';
}

/**
 * The browser's own "required" check speaks English ("Please fill out this field"). The rate inputs replace that bubble
 * with the Spanish required message; typing clears it again so the normal checks run.
 */
export function rateRequiredInvalid(event: { currentTarget: HTMLInputElement }): void {
  event.currentTarget.setCustomValidity(T.owner.fields.rateRequired);
}

export function clearRateInvalid(event: { currentTarget: HTMLInputElement }): void {
  event.currentTarget.setCustomValidity('');
}

export function cancelErrorMessage(code: string): string {
  return code === 'CONFLICT' ? T.errors.cancel.CONFLICT : T.errors.unavailable;
}

export function ownerResponseErrorMessage(code: string): string {
  if (code === 'CONFLICT') return T.errors.ownerResponse.CONFLICT;
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') return T.errors.forbidden;
  return T.errors.unavailable;
}

export function workerResponseErrorMessage(code: string): string {
  if (code === 'PAYOUTS_NOT_ENABLED') return T.errors.workerResponse.PAYOUTS_NOT_ENABLED;
  if (code === 'WORKER_BUSY') return T.errors.workerResponse.WORKER_BUSY;
  if (code === 'CONFLICT') return T.errors.workerResponse.CONFLICT;
  return T.errors.unavailable;
}

export function applyErrorMessage(code: string): string {
  const copy = T.errors.apply;
  if (code === 'CONFLICT') return copy.CONFLICT;
  if (code === 'UNPROCESSABLE') return copy.UNPROCESSABLE;
  if (code === 'NOT_FOUND') return copy.NOT_FOUND;
  if (code === 'PAYOUTS_NOT_ENABLED') return copy.PAYOUTS_NOT_ENABLED;
  if (code === 'WORKER_BUSY') return copy.WORKER_BUSY;
  return T.errors.unavailable;
}

export function offerErrorMessage(code: string): string {
  if (code === 'CONFLICT') return T.errors.offer.CONFLICT;
  if (code === 'NOT_FOUND') return T.errors.offer.NOT_FOUND;
  return T.errors.unavailable;
}

/** True when an apply or accept stopped because the worker's payouts are not set up: the form links to Pagos (T1403). */
export function isPayoutsNotEnabled(result: ActionResult): boolean {
  return result !== null && !result.ok && result.code === 'PAYOUTS_NOT_ENABLED';
}

/** The line shown under a form after its action ran. Null before the first submit. */
export function resultMessage(result: ActionResult): string | null {
  if (!result) return null;
  if (!result.ok) {
    switch (result.scope) {
      case 'posting':
        return postingErrorMessage(result.code);
      case 'cancel':
        return cancelErrorMessage(result.code);
      case 'ownerResponse':
        return ownerResponseErrorMessage(result.code);
      case 'workerResponse':
        return workerResponseErrorMessage(result.code);
      case 'apply':
        return applyErrorMessage(result.code);
      case 'offer':
        return offerErrorMessage(result.code);
    }
  }
  if (result.matchStatus) {
    const m = matchMessage(result.matchStatus, result.matchReason);
    if (m) return m;
  }
  return T.results[result.key === 'accepted' || result.key === 'declined' ? 'saved' : result.key];
}
