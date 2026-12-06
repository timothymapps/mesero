import Link from 'next/link';
import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { requireUser } from 'lib/session';
import { isWorkerFor } from 'server/nav';

// Worker sub-tabs are shown only to gig workers (same rule as the sidebar's "Mi trabajo", T1304). Profile and
// Notificaciones stay for everyone: an owner reaches Mi perfil to create a worker profile.
export default async function MeLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const isWorker = await isWorkerFor(user.id);
  const workerLinks = [
    { href: '/me/shifts', label: esPR.me.nav.shifts },
    { href: '/me/availability', label: esPR.me.nav.availability },
    { href: '/me/calendar', label: esPR.me.nav.calendar },
    { href: '/me/hours', label: esPR.me.nav.hours },
    { href: '/me/time-off', label: esPR.requests.staff.navLabel },
  ];
  const links = [
    ...(isWorker ? workerLinks : []),
    { href: '/me/profile', label: esPR.me.nav.profile },
    { href: '/me/notifications', label: esPR.me.nav.notifications },
    ...(isWorker
      ? [
          { href: '/me/payouts', label: esPR.me.nav.payouts },
          { href: '/earnings', label: esPR.me.nav.earnings },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap gap-4 border-b border-gray-200 pb-3">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="text-sm font-medium text-gray-700 hover:text-gray-900 hover:underline">
            {l.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
