// Spanish copy for failed recommendation calls (T606). Never shows raw service error text.
import { esPR } from '@mesero/ui/i18n';

/** `code` is the ServiceError code, or null when the service itself was unreachable. */
export function gapsErrorMessage(code: string | null): string {
  const copy = esPR.recommend.fillGaps.errors;
  if (code === 'NOT_FOUND') return copy.NOT_FOUND;
  if (code === 'CONFLICT') return copy.CONFLICT;
  if (code === 'UNAVAILABLE' || code === null) return copy.UNAVAILABLE;
  return copy.generic;
}

/** The worker's own list: a missing profile is handled by the page; anything else is shown as unavailable or generic. */
export function forYouErrorMessage(code: string | null): string {
  if (code === null || code === 'UNAVAILABLE') return esPR.recommend.forYou.unavailable;
  return esPR.recommend.fillGaps.errors.generic;
}
