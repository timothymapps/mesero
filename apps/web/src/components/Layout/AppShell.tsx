'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import SignOutButton from 'components/auth/SignOutButton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from 'components/ui/dialog';
import Wordmark from 'components/Header/Wordmark';
import { INBOX_SEEN_EVENT } from 'components/notifications/inbox';
import { cn } from 'lib/utils';
import { currentHref, restaurantInPath, selectGroups, type NavGroup } from './nav-groups';
import { NAV_ICONS } from './nav-icons';
import PageTransition from './PageTransition';

export type { NavGroup, NavItem } from './nav-groups';

type Tone = 'inverse' | 'light';

/** The link that carries the unread dot (T1822): the in-app notifications list. */
export const NOTIFICATIONS_HREF = '/me/notifications';

function NavGroups({
  groups,
  current,
  tone,
  onNavigate,
  unread = false,
}: {
  groups: NavGroup[];
  current: string | null;
  tone: Tone;
  onNavigate?: () => void;
  /** Show the unread dot on the Notificaciones link. */
  unread?: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => {
        const headingId = `${tone}-nav-${group.key}`;
        return (
          <section key={group.key} aria-labelledby={group.label ? headingId : undefined} data-nav-group={group.kind}>
            {group.label ? (
              <h2
                id={headingId}
                className={cn(
                  'px-3 pb-1 text-xs font-semibold uppercase tracking-wide',
                  tone === 'inverse' ? 'text-canvas/70' : 'text-muted-foreground',
                )}
              >
                {group.label}
              </h2>
            ) : null}
            <ul className="flex flex-col gap-1">
              {group.items.map((item) => {
                const isCurrent = item.href === current;
                const Icon = NAV_ICONS[item.icon];
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={onNavigate}
                      className={cn(
                        'relative flex min-h-11 items-center gap-3 rounded-control px-3 text-sm font-semibold transition-motion-colors',
                        isCurrent
                          ? 'bg-flag text-white shadow-soft'
                          : tone === 'inverse'
                            ? 'text-canvas/85 hover:bg-white/10 hover:text-canvas'
                            : 'text-ink hover:bg-accent',
                      )}
                    >
                      {/* Active indicator (T1812): a bar that eases in on the link that became current. It mounts with the
                          link, so it plays on each change of page and rests under reduced motion. */}
                      {isCurrent ? (
                        <span aria-hidden="true" data-nav-indicator className="absolute inset-y-2 left-1 w-1 rounded-full bg-white animate-scale-in" />
                      ) : null}
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      {item.label}
                      {unread && item.href === NOTIFICATIONS_HREF ? (
                        <span data-unread-dot className="ml-auto flex items-center">
                          <span aria-hidden="true" className="size-2 rounded-full bg-flag ring-2 ring-white" />
                          <span className="sr-only">{esPR.notifications.inbox.unreadDot}</span>
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/**
 * Signed-in shell (M12). Desktop (≥ 1024 px): navy sidebar with the wordmark, the nav links and sign-out.
 * Mobile: a top bar whose menu button opens the same links in a dialog (focus trapped, Escape closes).
 * The groups come from the server layout (core.nav_link, T1206); this component picks the current restaurant
 * group from the pathname, marks the longest matching link as current, and renders them. It grants nothing.
 */
export default function AppShell({
  groups,
  children,
  unreadNotifications = false,
}: {
  groups: NavGroup[];
  children: ReactNode;
  /** From the server layout (T1822): the user has unread in-app notifications. */
  unreadNotifications?: boolean;
}) {
  const pathname = usePathname();
  // The dot goes once the list marks everything seen (MarkInboxSeen fires the event); the layout is not re-rendered
  // on client navigation, so the server value alone would keep it until a full reload.
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const onSeen = () => setSeen(true);
    window.addEventListener(INBOX_SEEN_EVENT, onSeen);
    return () => window.removeEventListener(INBOX_SEEN_EVENT, onSeen);
  }, []);
  const unread = unreadNotifications && !seen;
  // The server sends every group the user may see; the URL decides which restaurant is current (T1206).
  const shown = selectGroups(groups, restaurantInPath(groups, pathname));
  const current = currentHref(shown, pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="min-h-screen bg-canvas lg:flex">
      <aside className="vt-app-sidebar hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:bg-ink lg:px-4 lg:py-6">
        <div className="px-3 pb-6">
          <Wordmark href="/" tone="inverse" mark />
        </div>
        <nav aria-label={esPR.common.appNav.label} className="min-h-0 overflow-y-auto">
          <NavGroups groups={shown} current={current} tone="inverse" unread={unread} />
        </nav>
        <div className="mt-auto px-1 pt-6">
          <SignOutButton className="flex min-h-11 w-full items-center rounded-control px-3 text-left text-sm font-semibold text-canvas/85 hover:bg-white/10 hover:text-canvas" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="vt-app-topbar sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-divider bg-canvas px-4 py-1 lg:hidden">
          <Wordmark href="/" mark />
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
              <NavGroups groups={shown} current={current} tone="light" unread={unread} onNavigate={() => setMenuOpen(false)} />
            </nav>
            <div className="mt-auto border-t border-divider pt-4">
              <SignOutButton className="flex min-h-11 w-full items-center rounded-control px-3 text-left text-sm font-semibold text-ink hover:bg-accent" />
            </div>
          </DialogContent>
        </Dialog>

        {/* Pages are capped at a reading width; a page that holds a wide board (the schedule, T1307) marks itself
            data-page-width="full" and gets the whole content width instead.
            T1811: the content cross-fades between pages; the sidebar and top bar (vt-app-*) stay still. */}
        <PageTransition>
          <main className="mx-auto w-full min-w-0 max-w-4xl flex-1 px-4 py-6 sm:px-6 lg:py-8 has-[[data-page-width=full]]:max-w-none">
            {children}
          </main>
        </PageTransition>
      </div>
    </div>
  );
}
