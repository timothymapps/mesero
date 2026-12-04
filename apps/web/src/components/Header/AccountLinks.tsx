'use client';

import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { buttonVariants } from 'components/ui/button';
import { authClient } from 'lib/auth/client';
import SignOutButton from 'components/auth/SignOutButton';

/**
 * The header's right side. Reads the session in the browser so the public pages stay static:
 * signed out → "Iniciar sesión" (flag-red marketing button); signed in → "Mi cuenta" and "Cerrar sesión".
 * While the session loads it shows the sign-in button, which is also the correct no-JS fallback.
 */
export default function AccountLinks({ variant }: { variant: 'desktop' | 'mobile' }) {
  const { data } = authClient.useSession();
  const signedIn = Boolean(data?.user);
  const desktop = variant === 'desktop';
  const signIn = desktop
    ? buttonVariants({ variant: 'marketing', size: 'sm' })
    : buttonVariants({ variant: 'marketing', size: 'lg' }) + ' w-full';
  const account = desktop
    ? buttonVariants({ variant: 'outline', size: 'sm' })
    : buttonVariants({ variant: 'outline', size: 'lg' }) + ' w-full';
  const secondary = desktop
    ? 'inline-flex min-h-11 items-center text-sm font-semibold text-ink underline-offset-4 hover:text-cobalt hover:underline'
    : 'flex min-h-11 w-full items-center rounded-control px-3 text-left text-base font-semibold text-ink hover:bg-accent';

  if (!signedIn) {
    return (
      <Link href="/login" className={signIn}>
        {esPR.nav.login}
      </Link>
    );
  }
  return (
    <>
      <Link href="/me" className={account}>
        {esPR.nav.account}
      </Link>
      <SignOutButton className={secondary} />
    </>
  );
}
