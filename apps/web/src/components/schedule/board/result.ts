// Result shape returned by the schedule Server Actions (T501). Pure and client-safe: no server imports.
// Failures carry a code and the Spanish message for it, never raw service text.
import type { ShiftDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';

export type ActionCode =
  | 'INVALID'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'SHIFT_OVERLAP'
  | 'OCCUPIED'
  | 'CONFLICT'
  | 'UNAVAILABLE'
  | 'BEYOND_HORIZON'
  | 'GENERIC';

export interface ActionFailure {
  ok: false;
  code: ActionCode;
  message: string;
  /** The shift as the server holds it now, when a failed move could re-read it. */
  shift?: ShiftDto;
}

export type ActionResult<T> = { ok: true; data: T } | ActionFailure;

/** Spanish message for each failure code. Overlap and occupied share one message. */
export function actionMessage(code: ActionCode): string {
  const copy = esPR.owner.schedule.actionErrors;
  switch (code) {
    case 'SHIFT_OVERLAP':
    case 'OCCUPIED':
      return copy.overlap;
    case 'CONFLICT':
      return copy.conflict;
    case 'UNAVAILABLE':
      return copy.unavailable;
    case 'NOT_FOUND':
      return copy.notFound;
    case 'FORBIDDEN':
      return copy.forbidden;
    case 'INVALID':
      return copy.invalid;
    case 'BEYOND_HORIZON':
      return copy.beyondHorizon;
    default:
      return copy.generic;
  }
}

export function failure(code: ActionCode, shift?: ShiftDto): ActionFailure {
  return shift ? { ok: false, code, message: actionMessage(code), shift } : { ok: false, code, message: actionMessage(code) };
}
