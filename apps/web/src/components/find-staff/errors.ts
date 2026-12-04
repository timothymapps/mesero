// Spanish copy for a failed Marketplace search (T604). Never shows raw service error text.
import { esPR } from '@mesero/ui/i18n';

/** `code` is the ServiceError code, or null when the service itself was unavailable. */
export function findStaffErrorMessage(code: string | null): string {
  const copy = esPR.owner.findStaff.errors;
  if (code === 'VALIDATION') return copy.filters;
  if (code === 'RATE_LIMITED') return copy.rateLimited;
  return copy.unavailable;
}
