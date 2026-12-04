// Sign-in destination hint (M12, T1202). A purely client-side preference: it only chooses where the browser goes
// after sign-in when the URL has no explicit ?next=. It is kept in sessionStorage and never sent to any service.

export type SignInDestination = 'gigs' | 'restaurants';

export const DESTINATION_PATHS: Record<SignInDestination, string> = {
  gigs: '/gigs',
  restaurants: '/restaurants',
};

export const DESTINATION_STORAGE_KEY = 'mesero.signInDestination';

function isDestination(value: unknown): value is SignInDestination {
  return value === 'gigs' || value === 'restaurants';
}

/** Reads the stored hint. Call from an effect (browser only). Unknown or missing values read as no choice. */
export function readDestinationHint(): SignInDestination | null {
  try {
    const value = window.sessionStorage.getItem(DESTINATION_STORAGE_KEY);
    return isDestination(value) ? value : null;
  } catch {
    // Storage can be blocked (private modes, embedded frames); the hint is optional, so fall back silently.
    return null;
  }
}

export function writeDestinationHint(value: SignInDestination): void {
  try {
    window.sessionStorage.setItem(DESTINATION_STORAGE_KEY, value);
  } catch {
    // Same as above: without storage the choice simply lasts for this render.
  }
}

/**
 * The post-sign-in path. An explicit, already-sanitised ?next= always wins; otherwise a chosen hint maps to its
 * path; otherwise the page default (`/`, today's behaviour).
 */
export function resolveDestination(
  explicitNext: string | null,
  hint: SignInDestination | null,
  fallback: string,
): string {
  if (explicitNext !== null) return explicitNext;
  return hint ? DESTINATION_PATHS[hint] : fallback;
}
