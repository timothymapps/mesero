import { esPR } from '@mesero/ui/i18n';

/** Spanish message for an action error code. Unknown codes get the generic message; raw service text is never shown. */
export function meErrorMessage(code: string): string {
  const errors: Record<string, string | undefined> = esPR.me.errors;
  return (Object.prototype.hasOwnProperty.call(errors, code) ? errors[code] : undefined) ?? esPR.me.errors.generic;
}
