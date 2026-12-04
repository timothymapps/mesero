import Link from 'next/link';
import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';

export default function MeLayout({ children }: { children: ReactNode }) {
  const links = [
    { href: '/me/shifts', label: esPR.me.nav.shifts },
    { href: '/me/availability', label: esPR.me.nav.availability },
    { href: '/me/calendar', label: esPR.me.nav.calendar },
    { href: '/me/hours', label: esPR.me.nav.hours },
    { href: '/me/profile', label: esPR.me.nav.profile },
    { href: '/me/notifications', label: esPR.me.nav.notifications },
    { href: '/me/payouts', label: esPR.me.nav.payouts },
    { href: '/earnings', label: esPR.me.nav.earnings },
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
