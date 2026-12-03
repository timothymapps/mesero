import { esPR } from '@mesero/ui/i18n';

const KNOWN_CODES = [
  'UNAUTHENTICATED',
  'INVALID_INPUT',
  'NOT_FOUND',
  'FORBIDDEN',
  'INVALID_TRANSITION',
  'PHONE_NOT_VERIFIED',
  'SEAT_LIMIT',
  'CONFLICT',
  'INVITE_INVALID',
  'INVITE_EXPIRED',
  'ALREADY_MEMBER',
] as const;

type KnownCode = (typeof KNOWN_CODES)[number];

/** Spanish message for an error code returned by a hiring action. Unknown codes get the generic message. */
export function hiringErrorMessage(code: string): string {
  return (KNOWN_CODES as readonly string[]).includes(code)
    ? esPR.team.errors[code as KnownCode]
    : esPR.team.errors.generic;
}
