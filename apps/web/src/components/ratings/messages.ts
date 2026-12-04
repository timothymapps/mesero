// Spanish copy for ratings, blocks and reports (T611). Takes the Marketplace error code (or null when the service
// was unavailable) and never shows raw service text.
import { esPR } from '@mesero/ui/i18n';

/** `overrides` maps a code to a more specific message for one action (e.g. CONFLICT on a rating). */
export function ratingsFailure(code: string | null, overrides: Partial<Record<string, string>> = {}): string {
  const copy = esPR.ratings.errors;
  const specific = code === null ? undefined : overrides[code];
  if (specific) return specific;
  if (code === 'VALIDATION') return copy.invalid;
  return copy.generic;
}
