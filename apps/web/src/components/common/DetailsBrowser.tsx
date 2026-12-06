'use client';

// "Ver detalles" browsing for a list of cards (T1702). The page wraps its list in <DetailsBrowser entries={…}>, each
// card renders <ViewDetailsButton id={…}>. The open item lives in the URL as `?detalle=<id>` (other query params
// kept), written with the native History API, which Next.js folds into its router: back/forward and a reload reopen
// the same item, and no server round trip happens on open, close or Anterior / Siguiente.
// Opening pushes one history entry; moving through the list replaces it, so Back closes the sheet. Closing restores
// the scroll position and returns focus to the "Ver detalles" button that opened it.
// Motion (T1811): open, close and Anterior / Siguiente run inside a View Transition (lib/view-transition.ts), with the
// state change flushed synchronously inside it. Browser Back/Forward and a `?detalle=` link (reload, shared URL) change
// the URL outside it, so they open or close without animation. No support or reduced motion: instant.
import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { esPR } from '@mesero/ui/i18n';
import { buttonVariants } from 'components/ui/button';
import { cn } from 'lib/utils';
import { runDetailTransition } from 'lib/view-transition';
import { ProfileSheet } from './ProfileSheet';

/** The query parameter that holds the open item. */
export const DETAIL_PARAM = 'detalle';
const URL_EVENT = 'mesero:detalle';

export type DetailEntry = {
  /** Unique within the list; goes in `?detalle=`. */
  id: string;
  /** Name shown as the sheet title. */
  title: string;
  /** Items move only within their group (e.g. the applicants of one posting). Omit for one list. */
  group?: string;
  /** The profile: carousel, name, rating, puestos, cuisines, about. Rendered on the server by the page. */
  content: ReactNode;
  /** The existing decision buttons for this item, if any. */
  actions?: ReactNode;
};

type DetailsContextValue = { open: (id: string, trigger: HTMLElement | null) => void; has: (id: string) => boolean };
const DetailsContext = createContext<DetailsContextValue | null>(null);

function readDetailParam(): string | null {
  return new URLSearchParams(window.location.search).get(DETAIL_PARAM);
}

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(URL_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(URL_EVENT, onChange);
  };
}

/** The current URL with `?detalle=` set to `id`, or removed when `id` is null. Other params and the hash stay. */
export function urlWithDetail(id: string | null, href = window.location.href): string {
  const url = new URL(href);
  if (id === null) url.searchParams.delete(DETAIL_PARAM);
  else url.searchParams.set(DETAIL_PARAM, id);
  return `${url.pathname}${url.search}${url.hash}`;
}

function writeUrl(mode: 'push' | 'replace', id: string | null) {
  const target = urlWithDetail(id);
  // Null state, as in the Next.js docs: its patched History API adds the router state it needs.
  if (mode === 'push') window.history.pushState(null, '', target);
  else window.history.replaceState(null, '', target);
  window.dispatchEvent(new Event(URL_EVENT));
}

/** Longest wait for the popstate that follows history.back() before the close transition gives up waiting. */
const BACK_TIMEOUT_MS = 500;

/**
 * history.back(), resolved once the popstate has been rendered (the sheet is gone), so a close transition captures
 * the new state. popstate is asynchronous; the store's own listener schedules the render and flushSync applies it.
 */
function historyBack(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('popstate', done);
      window.clearTimeout(timer);
      flushSync(() => undefined);
      resolve();
    };
    const timer = window.setTimeout(done, BACK_TIMEOUT_MS);
    window.addEventListener('popstate', done);
    window.history.back();
  });
}

export function DetailsBrowser({ entries, children }: { entries: readonly DetailEntry[]; children: ReactNode }) {
  // Server render: closed. After hydration the URL decides, so a reload with ?detalle= reopens the item.
  const openId = useSyncExternalStore(subscribe, readDetailParam, () => null);
  const [direction, setDirection] = useState<'previous' | 'next' | null>(null);
  const opened = useRef<{ trigger: HTMLElement | null; scrollY: number; pushed: boolean } | null>(null);

  const current = openId === null ? undefined : entries.find((e) => e.id === openId);
  const list = useMemo(
    () => (current === undefined ? [] : entries.filter((e) => (e.group ?? null) === (current.group ?? null))),
    [entries, current],
  );
  const index = current === undefined ? -1 : list.indexOf(current);

  const open = useCallback((id: string, trigger: HTMLElement | null) => {
    const pushed = readDetailParam() === null;
    opened.current = { trigger, scrollY: window.scrollY, pushed };
    runDetailTransition('open', () =>
      flushSync(() => {
        setDirection(null);
        writeUrl(pushed ? 'push' : 'replace', id);
      }),
    );
  }, []);
  const has = useCallback((id: string) => entries.some((e) => e.id === id), [entries]);
  const context = useMemo(() => ({ open, has }), [open, has]);

  const moveTo = (next: DetailEntry | undefined, dir: 'previous' | 'next') => {
    if (!next) return;
    runDetailTransition(dir, () =>
      flushSync(() => {
        setDirection(dir);
        writeUrl('replace', next.id);
      }),
    );
  };

  const closing = useRef(false);
  const close = () => {
    // Esc pressed twice before the transition applies the first close must not go back two entries.
    if (closing.current) return;
    closing.current = true;
    const state = opened.current;
    runDetailTransition('close', async () => {
      try {
        // Back to the entry before the sheet when this page opened it; otherwise (reload, shared link) drop the param.
        if (state?.pushed) await historyBack();
        else flushSync(() => writeUrl('replace', null));
      } finally {
        closing.current = false;
      }
    });
  };

  const onCloseAutoFocus = (event: Event) => {
    const state = opened.current;
    opened.current = null;
    event.preventDefault();
    if (state?.trigger?.isConnected) {
      state.trigger.focus({ preventScroll: true });
      window.scrollTo({ top: state.scrollY, left: window.scrollX });
      requestAnimationFrame(() => window.scrollTo({ top: state.scrollY, left: window.scrollX }));
      return;
    }
    // Opened from the URL: focus the button of the item that was showing, scrolling it into view.
    const fallback = [...document.querySelectorAll<HTMLElement>('[data-detail-trigger]')].find(
      (el) => el.dataset.detailTrigger === current?.id,
    );
    fallback?.focus();
  };

  return (
    <DetailsContext.Provider value={context}>
      {children}
      {current ? (
        <ProfileSheet
          open
          onOpenChange={(next) => {
            if (!next) close();
          }}
          title={current.title}
          itemKey={current.id}
          position={{ index: index + 1, total: list.length }}
          onPrevious={index > 0 ? () => moveTo(list[index - 1], 'previous') : undefined}
          onNext={index < list.length - 1 ? () => moveTo(list[index + 1], 'next') : undefined}
          direction={direction}
          actions={current.actions}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          {current.content}
        </ProfileSheet>
      ) : null}
    </DetailsContext.Provider>
  );
}

/**
 * "Ver detalles" on a card. Renders nothing outside a DetailsBrowser, or when the browser has no entry for `id`, so a
 * card used elsewhere keeps its exact current look.
 */
export function ViewDetailsButton({ id, name, className }: { id: string; name: string; className?: string }) {
  const context = useContext(DetailsContext);
  if (!context || !context.has(id)) return null;
  const D = esPR.common.details;
  return (
    <button
      type="button"
      data-detail-trigger={id}
      onClick={(event) => context.open(id, event.currentTarget)}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), className)}
    >
      {D.open}{' '}
      <span className="sr-only">{D.openFor.replace('{name}', name)}</span>
    </button>
  );
}
