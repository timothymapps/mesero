import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAMES, isProtectedPath } from 'lib/auth-cookies';

/**
 * Coarse, optimistic redirect only: no session cookie on a signed-in-only path → sign-in page.
 * It never grants access; pages and actions re-check with lib/session.ts.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (!isProtectedPath(pathname)) return NextResponse.next();
  if (SESSION_COOKIE_NAMES.some((name) => req.cookies.has(name))) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  url.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    '/restaurants/:path*',
    '/team/:path*',
    '/billing/:path*',
    '/schedule/:path*',
    '/me/:path*',
    '/find-staff/:path*',
    '/fill-gaps/:path*',
    '/offers/:path*',
    '/payments/:path*',
    '/join/:path*',
  ],
};
