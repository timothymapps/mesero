// Names of session cookies the proxy may look for. Presence only: the proxy never trusts them;
// real checks happen in lib/session.ts against the database. T202 replaces these with Better Auth's.
export const SESSION_COOKIE_NAMES = ['next-auth.session-token', '__Secure-next-auth.session-token'] as const;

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
] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
