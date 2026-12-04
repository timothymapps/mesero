// Spanish copy for notification actions (T701). Pure: safe to import from client components.
// Actions return codes only; raw service text is never shown.
import { esPR } from '@mesero/ui/i18n';

export type NotificationsResult = { ok: true } | { ok: false; code: string } | null;

const T = esPR.notifications;

/** Maps an error code to copy: VALIDATION and UNAVAILABLE have their own text, anything else is generic. */
function copyFor(code: string, copy: { VALIDATION: string; UNAVAILABLE: string; generic: string }): string {
  if (code === 'VALIDATION') return copy.VALIDATION;
  if (code === 'UNAVAILABLE') return copy.UNAVAILABLE;
  return copy.generic;
}

export function pushErrorMessage(code: string): string {
  return copyFor(code, T.push.errors);
}

export function preferencesErrorMessage(code: string): string {
  return copyFor(code, T.preferences.errors);
}
