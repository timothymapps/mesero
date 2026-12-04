'use client';

import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { authClient } from 'lib/auth/client';
import SignOutButton from 'components/auth/SignOutButton';

/**
 * The header's right side. Reads the session in the browser so the public pages stay static:
 * signed out → "Iniciar sesión"; signed in → "Mi cuenta" and "Cerrar sesión". While the session loads it shows
 * the sign-in button, which is also the correct no-JS fallback.
 */
export default function AccountLinks({ variant }: { variant: 'desktop' | 'mobile' }) {
  const { data } = authClient.useSession();
  const signedIn = Boolean(data?.user);
  const desktop = variant === 'desktop';
  const primary = desktop
    ? 'rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500'
    : 'block rounded-lg px-3 py-2 text-base font-semibold text-indigo-600 hover:bg-gray-50';
  const secondary = desktop
    ? 'text-sm font-semibold leading-6 text-gray-900 hover:text-indigo-600'
    : 'block w-full rounded-lg px-3 py-2 text-left text-base font-semibold text-gray-900 hover:bg-gray-50';

  if (!signedIn) {
    return (
      <Link href="/login" className={primary}>
        {esPR.nav.login}
      </Link>
    );
  }
  return (
    <>
      <Link href="/me" className={primary}>
        {esPR.nav.account}
      </Link>
      <SignOutButton className={secondary} />
    </>
  );
}
