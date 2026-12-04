'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { authClient } from 'lib/auth/client';

/** Ends the session, then returns to the home page. */
export default function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      className={className}
      onClick={async () => {
        setPending(true);
        try {
          await authClient.signOut();
        } finally {
          router.push('/');
          router.refresh();
        }
      }}
    >
      {esPR.nav.signOut}
    </button>
  );
}
