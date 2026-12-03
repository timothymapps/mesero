import { esPR } from '@mesero/ui/i18n';

const KNOWN_CODES = ['BILLING_DISABLED', 'INVALID_INPUT', 'FORBIDDEN', 'STRIPE_ERROR'] as const;

type KnownCode = (typeof KNOWN_CODES)[number];

/** Spanish message for a billing error code. Unknown codes get the generic message. */
export function billingErrorMessage(code: string): string {
  return (KNOWN_CODES as readonly string[]).includes(code)
    ? esPR.billing.errors[code as KnownCode]
    : esPR.billing.errors.generic;
}
