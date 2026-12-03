import Link from 'next/link';
import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { requireUser } from 'lib/session';
import { requireTermsAccepted } from 'lib/terms';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  await requireTermsAccepted(user.id);
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white">
        <nav className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <Link href="/restaurants" className="text-sm font-semibold text-gray-900 hover:underline">
            {esPR.owner.nav.restaurants}
          </Link>
        </nav>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
    </div>
  );
}
