// Single source of truth for the legal text version (T212). Bump it whenever TermsOfService or PrivacyPolicy
// changes: every user is then asked to accept again. The wording itself is a placeholder until G4 (counsel).
export const TERMS_VERSION = '2026-12-03-placeholder';

/** Set by the sign-up checkbox; read once by the server gate (lib/terms.ts), then irrelevant. */
export const TERMS_CONSENT_COOKIE = 'mesero_terms_consent';

/** Cookie string the client sets when the user ticks the consent checkbox (30 min, this site only). */
export function consentCookie(version: string = TERMS_VERSION): string {
  return `${TERMS_CONSENT_COOKIE}=${encodeURIComponent(version)}; Path=/; Max-Age=1800; SameSite=Lax`;
}

/** Cookie string that withdraws the pending consent (checkbox unticked). */
export function clearConsentCookie(): string {
  return `${TERMS_CONSENT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export const TERMS_ACCEPT_PATH = '/aceptar-terminos';
