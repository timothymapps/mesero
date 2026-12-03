// Spanish copy for a failed Workforce call (T503). Never shows raw service error text.
import { esPR } from '@mesero/ui/i18n';

/** `code` is the ServiceError code, or null when the service itself was unavailable. */
export function scheduleErrorMessage(code: string | null): string {
  const copy = esPR.owner.schedule.errors;
  if (code === null || code === 'UNAVAILABLE') return copy.unavailable;
  if (code === 'FORBIDDEN' || code === 'FORBIDDEN_TENANT') return copy.FORBIDDEN;
  if (code === 'NOT_FOUND') return copy.NOT_FOUND;
  return copy.generic;
}
