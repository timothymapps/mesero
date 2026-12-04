import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { requireUser } from 'lib/session';
import { requireTermsAccepted } from 'lib/terms';
import { env } from 'lib/env';
import AppShell, { type AppNavItem } from 'components/Layout/AppShell';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  await requireTermsAccepted(user.id);
  const showBilling = env().SUBSCRIPTION_REQUIRED;
  // Same destinations as the old top bar, for every signed-in user (there is no role split in the nav today).
  const items: AppNavItem[] = [
    { href: '/restaurants', label: esPR.owner.nav.restaurants },
    { href: '/me', label: esPR.owner.schedule.myShiftsNav },
    ...(showBilling ? [{ href: '/billing', label: esPR.billing.nav }] : []),
  ];
  return <AppShell items={items}>{children}</AppShell>;
}
