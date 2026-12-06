'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from 'lib/utils';

export type MeTab = { href: string; label: string };

/** The tab whose href is the longest prefix of the path (`/me/shifts/3` keeps "Turnos" current). */
export function currentMeTab(tabs: MeTab[], pathname: string | null): string | null {
  if (!pathname) return null;
  let best: string | null = null;
  for (const tab of tabs) {
    const matches = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
    if (matches && (best === null || tab.href.length > best.length)) best = tab.href;
  }
  return best;
}

/**
 * The /me sub-tabs (T1812). The active tab gets an underline bar that eases in when it becomes current. It mounts with
 * the tab, so it plays on each change of page and rests under reduced motion. Links are the same as before.
 */
export function MeTabs({ tabs }: { tabs: MeTab[] }) {
  const current = currentMeTab(tabs, usePathname());
  return (
    <nav className="flex flex-wrap gap-4 border-b border-gray-200 pb-3">
      {tabs.map((tab) => {
        const isCurrent = tab.href === current;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isCurrent ? 'page' : undefined}
            className={cn(
              'relative text-sm font-medium transition-motion-colors hover:text-gray-900 hover:underline',
              isCurrent ? 'font-semibold text-gray-900' : 'text-gray-700',
            )}
          >
            {tab.label}
            {isCurrent ? (
              <span aria-hidden="true" data-nav-indicator className="absolute -bottom-3 left-0 right-0 h-0.5 rounded-full bg-flag animate-scale-in" />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
