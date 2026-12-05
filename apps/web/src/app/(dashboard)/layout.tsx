import type { ReactNode } from 'react';
import { requireUser } from 'lib/session';
import { requireTermsAccepted } from 'lib/terms';
import AppShell from 'components/Layout/AppShell';
import { navFor } from 'server/nav';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  await requireTermsAccepted(user.id);
  // Links come from core.nav_link for this user's type (T1206). A layout cannot read its child segments' params,
  // so every restaurant group the user may see is sent and AppShell picks the current one from the pathname.
  // Navigation only: each page still runs its own requireMembership / requireOwner.
  const groups = await navFor(user.id);
  return <AppShell groups={groups}>{children}</AppShell>;
}
