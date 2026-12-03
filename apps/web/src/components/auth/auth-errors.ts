import { esPR } from '@mesero/ui/i18n';

/** Shape of the error returned by Better Auth's client (`{ data, error }`). */
type AuthErrorLike = { status?: number; code?: string } | null | undefined;

const RATE_LIMIT_CODES = new Set(['TOO_MANY_ATTEMPTS']);
const INVALID_CODE_CODES = new Set(['INVALID_OTP', 'OTP_EXPIRED', 'OTP_NOT_FOUND']);

/** Maps a phone OTP send/verify error to the Spanish message shown to the user. */
export function phoneErrorMessage(error: AuthErrorLike, kind: 'send' | 'verify'): string {
  if (error?.status === 429 || (error?.code !== undefined && RATE_LIMIT_CODES.has(error.code))) {
    return esPR.auth.errors.rateLimited;
  }
  const invalidCode = error?.code !== undefined && INVALID_CODE_CODES.has(error.code);
  // Better Auth answers a wrong or expired code with HTTP 400; treat that as invalid even without a code.
  if (kind === 'verify' && (invalidCode || error?.status === 400)) {
    return esPR.auth.errors.invalidCode;
  }
  return esPR.auth.errors.generic;
}
