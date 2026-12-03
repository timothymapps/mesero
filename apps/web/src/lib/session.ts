import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { nextAuthOptions } from 'pages/api/auth/[...nextauth]';

export interface SessionUser {
  id: string;
  name: string | null;
  email: string | null;
}

/**
 * The signed-in user, re-read from the database on every request (deduplicated per render with
 * React `cache`). Authorization decisions must use this, never the proxy's cookie check.
 * Backed by NextAuth until T202 switches it to Better Auth; callers do not change.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const session = await getServerSession(nextAuthOptions);
  const user = session?.user as { id?: string; name?: string | null; email?: string | null } | undefined;
  if (!user?.id) return null;
  return { id: user.id, name: user.name ?? null, email: user.email ?? null };
});

/** Returns the user or redirects to the sign-in page. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect('/login');
  return user;
}
