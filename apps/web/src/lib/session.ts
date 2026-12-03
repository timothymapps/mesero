import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from 'lib/auth/server';

export interface SessionUser {
  id: string;
  name: string;
  phoneVerified: boolean;
  isPlatformAdmin: boolean;
}

/**
 * The signed-in user for this request (deduplicated per render with React `cache`).
 * Authorization (memberships, roles) is always read from the database separately — see T205.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  // headers() first: it marks the route dynamic before getAuth() reads env, so `next build` never needs runtime env.
  const h = await headers();
  const session = await getAuth().api.getSession({ headers: h });
  if (!session) return null;
  const u = session.user as typeof session.user & {
    phoneNumberVerified?: boolean | null;
    isPlatformAdmin?: boolean | null;
  };
  return {
    id: u.id,
    name: u.name,
    phoneVerified: u.phoneNumberVerified === true,
    isPlatformAdmin: u.isPlatformAdmin === true,
  };
});

/** Returns the user or redirects to the sign-in page. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect('/login');
  return user;
}
