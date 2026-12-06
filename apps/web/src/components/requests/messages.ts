// Spanish copy for the time off and swap actions (T1505). Pure: safe in client components. Only codes are read.
import { esPR } from '@mesero/ui/i18n';
import type { RequestResult, RequestResultKey } from './actions';

const T = esPR.requests;

const SUCCESS: Record<RequestResultKey, string> = {
  requested: T.staff.requested,
  cancelled: T.staff.cancelled,
  swapRequested: T.staff.swapRequested,
  swapCancelled: T.staff.swapCancelled,
  approved: T.owner.approved,
  denied: T.owner.denied,
};

export function requestErrorMessage(code: string): string {
  if (code === 'VALIDATION') return T.errors.VALIDATION;
  if (code === 'CONFLICT') return T.errors.CONFLICT;
  if (code === 'FORBIDDEN') return T.errors.FORBIDDEN;
  if (code === 'SELF_DECISION') return T.errors.SELF_DECISION;
  if (code === 'UNPROCESSABLE') return T.errors.UNPROCESSABLE;
  if (code === 'NOT_FOUND') return T.errors.NOT_FOUND;
  if (code === 'OCCUPIED' || code === 'SHIFT_OVERLAP') return T.errors.OCCUPIED;
  return T.errors.unavailable;
}

export function requestResultMessage(result: RequestResult): string | null {
  if (result === null) return null;
  return result.ok ? SUCCESS[result.key] : requestErrorMessage(result.code);
}
