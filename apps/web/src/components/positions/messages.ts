// Spanish copy for positions actions (T1001). Pure: safe to import from client components.
// Actions return codes only; raw service text is never shown.
import { esPR } from '@mesero/ui/i18n';

export type PositionResult =
  | { ok: true; key: 'created' | 'renamed' | 'archived' | 'restored' | 'common'; added?: number }
  | { ok: false; code: string }
  | null;

const T = esPR.owner.positions;

export function positionErrorMessage(code: string): string {
  if (code === 'CONFLICT') return T.errors.CONFLICT;
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') return T.errors.forbidden;
  if (code === 'VALIDATION') return T.errors.validation;
  return T.errors.unavailable;
}

/** The line shown under a form after its action ran. Null before the first submit. */
export function positionResultMessage(result: PositionResult): string | null {
  if (!result) return null;
  if (!result.ok) return positionErrorMessage(result.code);
  if (result.key === 'common') return (result.added ?? 0) > 0 ? T.commonAdded : T.commonNone;
  return T[result.key];
}
