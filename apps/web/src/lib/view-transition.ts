// View Transitions for the "Ver detalles" sheet (T1811). Page changes use React's <ViewTransition> (see
// components/Layout/PageTransition.tsx), which runs inside Next.js navigations. The sheet is different: its open item
// lives in the URL through the History API and a useSyncExternalStore, which React never renders as a Transition, so
// this helper calls document.startViewTransition itself and the caller flushes its update synchronously inside it.
//
// While a sheet transition runs, <html> carries `data-detail-vt="open|close|next|previous"`; styles/view-transitions.css
// keys the sheet's and the card's view-transition-name and the animations on it. Where the API is missing, or the
// visitor prefers reduced motion, the update runs at once with no attribute and no animation: same end state.

/** The attribute on <html> that names the running sheet transition. */
export const DETAIL_VT_ATTR = 'data-detail-vt';

export type DetailTransition = 'open' | 'close' | 'next' | 'previous';

type ViewTransitionLike = {
  ready: Promise<unknown>;
  finished: Promise<unknown>;
  updateCallbackDone: Promise<unknown>;
};
type StartViewTransition = (update: () => void | Promise<void>) => ViewTransitionLike;

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** True when the browser has View Transitions and the visitor has not asked for less motion. */
export function canAnimateDetail(): boolean {
  const start = (document as Document & { startViewTransition?: unknown }).startViewTransition;
  return typeof start === 'function' && !prefersReducedMotion();
}

let running = 0;

/**
 * Runs `update` (which must apply the DOM change synchronously, e.g. inside flushSync, or resolve once it has) inside
 * a view transition of the given kind. Without support or with reduced motion it simply calls `update`. Never throws
 * for the transition itself: a skipped or aborted transition still applies the update and logs nothing.
 */
export function runDetailTransition(kind: DetailTransition, update: () => void | Promise<void>): void {
  if (!canAnimateDetail()) {
    void update();
    return;
  }
  const root = document.documentElement;
  const token = ++running;
  root.setAttribute(DETAIL_VT_ATTR, kind);
  const clear = () => {
    // A newer transition (a quick second Siguiente) owns the attribute now; leave it.
    if (running === token) root.removeAttribute(DETAIL_VT_ATTR);
  };
  let transition: ViewTransitionLike;
  try {
    const start = (document as Document & { startViewTransition: StartViewTransition }).startViewTransition;
    transition = start.call(document, update);
  } catch {
    clear();
    void update();
    return;
  }
  // `ready` rejects when the transition is skipped (another one started, the tab was hidden): not an error.
  transition.ready.catch(() => undefined);
  // An error thrown by the update itself is real: surface it instead of letting the promises swallow it.
  transition.updateCallbackDone.catch((error: unknown) => console.error(error));
  transition.finished.catch(() => undefined).finally(clear);
}
