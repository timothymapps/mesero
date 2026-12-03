import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

/** Regions whose numbers may receive codes. Only +1 numbers from Puerto Rico and the US mainland. */
export const ALLOWED_PHONE_REGIONS = ['PR', 'US'] as const;

/**
 * Normalises user input to E.164 (`+17875550100`) or returns null.
 * Local 10-digit numbers default to Puerto Rico. Rejects invalid numbers and every region
 * outside PR/US — including other +1 (NANP) countries such as Canada or the Dominican Republic.
 */
export function normalizePhone(input: string, allowedCallingCodes: readonly string[] = ['+1']): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return null;
  const parsed = parsePhoneNumberFromString(trimmed, 'PR');
  if (!parsed || !parsed.isValid()) return null;
  if (!allowedCallingCodes.includes(`+${parsed.countryCallingCode}`)) return null;
  const region = parsed.country;
  if (!region || !(ALLOWED_PHONE_REGIONS as readonly string[]).includes(region)) return null;
  return parsed.number;
}

/** True only for input that is already in canonical E.164 form and allowed. */
export function isCanonicalPhone(value: string, allowedCallingCodes?: readonly string[]): boolean {
  return normalizePhone(value, allowedCallingCodes) === value;
}

/** `+17875550100` → `+1 •••-•••-0100`, for logs and UI confirmations. */
export function maskPhone(e164: string): string {
  return `${e164.slice(0, 2)} •••-•••-${e164.slice(-4)}`;
}
