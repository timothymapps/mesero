// Names of session cookies the proxy may look for. Presence only: the proxy never trusts them;
// real checks happen in lib/session.ts (Better Auth).
export const SESSION_COOKIE_NAMES = ['better-auth.session_token', '__Secure-better-auth.session_token'] as const;

/** Signed-in-only areas (App Router `(dashboard)` group). Keep in sync with the route folders. */
export const PROTECTED_PREFIXES = [
  '/restaurants',
  '/team',
  '/billing',
  '/schedule',
  '/me',
  '/find-staff',
  '/fill-gaps',
  '/offers',
  '/payments',
  '/join',
] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
