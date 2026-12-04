import Link from 'next/link';
import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { requireUser } from 'lib/session';
import { requireTermsAccepted } from 'lib/terms';
import { env } from 'lib/env';
import SignOutButton from 'components/auth/SignOutButton';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  await requireTermsAccepted(user.id);
  const showBilling = env().SUBSCRIPTION_REQUIRED;
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white">
        <nav className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-4">
            <Link href="/restaurants" className="text-sm font-semibold text-gray-900 hover:underline">
              {esPR.owner.nav.restaurants}
            </Link>
            <Link href="/me" className="text-sm font-semibold text-gray-900 hover:underline">
              {esPR.owner.schedule.myShiftsNav}
            </Link>
          </div>
          <div className="flex items-center gap-4">
            {showBilling ? (
              <Link href="/billing" className="text-sm font-semibold text-gray-900 hover:underline">
                {esPR.billing.nav}
              </Link>
            ) : null}
            <SignOutButton className="text-sm font-semibold text-gray-600 hover:underline" />
          </div>
        </nav>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
    </div>
  );
}
