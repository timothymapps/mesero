'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import SignOutButton from 'components/auth/SignOutButton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from 'components/ui/dialog';
import Wordmark from 'components/Header/Wordmark';
import { cn } from 'lib/utils';

export type AppNavItem = { href: string; label: string };

/** A link is current on its own path and on any path below it (`/me` covers `/me/shifts`). */
export function isCurrentPath(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ items, pathname, onNavigate }: { items: AppNavItem[]; pathname: string | null; onNavigate?: () => void }) {
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const current = isCurrentPath(pathname, item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={current ? 'page' : undefined}
              onClick={onNavigate}
              className={cn(
                'flex min-h-11 items-center rounded-control px-3 text-sm font-semibold transition-colors',
                current ? 'bg-flag text-white shadow-soft' : 'text-canvas/85 hover:bg-white/10 hover:text-canvas',
              )}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Signed-in shell (M12). Desktop (≥ 1024 px): navy sidebar with the wordmark, the nav links and sign-out.
 * Mobile: a top bar whose menu button opens the same links in a dialog (focus trapped, Escape closes).
 * The links come from the server layout, so this component only decides how they are shown.
 */
export default function AppShell({ items, children }: { items: AppNavItem[]; children: ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="min-h-screen bg-canvas lg:flex">
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:bg-ink lg:px-4 lg:py-6">
        <div className="px-3 pb-6">
          <Wordmark href="/" tone="inverse" />
        </div>
        <nav aria-label={esPR.common.appNav.label}>
          <NavLinks items={items} pathname={pathname} />
        </nav>
        <div className="mt-auto px-1 pt-6">
          <SignOutButton className="flex min-h-11 w-full items-center rounded-control px-3 text-left text-sm font-semibold text-canvas/85 hover:bg-white/10 hover:text-canvas" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-divider bg-canvas px-4 py-1 lg:hidden">
          <Wordmark href="/" />
          <button
            ref={menuButtonRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className="inline-flex size-11 items-center justify-center rounded-control text-ink hover:bg-accent"
          >
            <span className="sr-only">{esPR.nav.openMenu}</span>
            <svg className="size-6" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
        </header>

        <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
          <DialogContent
            aria-describedby={undefined}
            // Return focus to the menu button when the dialog closes (Escape, a link, or the close button).
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              menuButtonRef.current?.focus();
            }}
            className="left-0 top-0 flex h-dvh max-h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-6 rounded-none rounded-r-panel p-5 lg:hidden"
          >
            <DialogHeader>
              <DialogTitle className="font-display text-2xl text-ink">{esPR.common.appNav.menuTitle}</DialogTitle>
              <DialogDescription className="sr-only">{esPR.common.appNav.label}</DialogDescription>
            </DialogHeader>
            <nav aria-label={esPR.common.appNav.label}>
              <NavLinks items={items} pathname={pathname} onNavigate={() => setMenuOpen(false)} />
            </nav>
            <div className="mt-auto border-t border-divider pt-4">
              <SignOutButton className="flex min-h-11 w-full items-center rounded-control px-3 text-left text-sm font-semibold text-ink hover:bg-accent" />
            </div>
          </DialogContent>
        </Dialog>

        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
