'use client';

// The "Ver detalles" sheet (T1702): full screen on mobile, a large dialog from `sm` up. Radix Dialog gives the focus
// trap, Esc and the focus return. Swiping the sheet sideways (outside the photos and the controls) or pressing
// Anterior / Siguiente moves to the previous or next item of the list; it never decides anything: decisions are the
// explicit buttons the caller passes in `actions`.
// Motion (T1811): DetailsBrowser runs open, close and moves inside a View Transition (lib/view-transition.ts); the
// `data-vt-sheet` / `data-vt-card` hooks get their view-transition-name from styles/view-transitions.css only while it
// runs. No support or reduced motion: the change is instant. The carousel's own slide is not part of it.
import type { ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { cn } from 'lib/utils';
import { useSwipe } from './swipe';

const D = esPR.common.details;

export type ProfileSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The item's name, the dialog title. */
  title: string;
  /** Changes when the item changes: remounts the body (fresh carousel and action state) and replays the slide. */
  itemKey: string;
  /** 1-based position and list length, for "2 de 5". Omit for a single item. */
  position?: { index: number; total: number };
  /** Undefined at the ends of the list: the button is disabled and the swipe does nothing. */
  onPrevious?: () => void;
  onNext?: () => void;
  /** Which way the last move went (`data-direction` on the body); the slide itself is the View Transition. */
  direction?: 'previous' | 'next' | null;
  /** The existing decision buttons (Aceptar / Rechazar, Ofrecer turno, Aplicar). */
  actions?: ReactNode;
  /** Where focus goes when the sheet closes; default: back to the element focused before it opened. */
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
};

export function ProfileSheet({
  open,
  onOpenChange,
  title,
  itemKey,
  position,
  onPrevious,
  onNext,
  direction = null,
  actions,
  onCloseAutoFocus,
  children,
}: ProfileSheetProps) {
  const swipe = useSwipe({
    ignoreNested: true,
    onSwipe: (dir) => (dir === 'left' ? onNext?.() : onPrevious?.()),
  });
  const showNav = position !== undefined && position.total > 1;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/50 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
        <DialogPrimitive.Content
          data-testid="profile-sheet"
          data-vt-sheet=""
          onCloseAutoFocus={onCloseAutoFocus}
          // The whole sheet is the list swipe area (photos and controls excluded, see useSwipe ignoreNested), so the
          // click that may follow a swipe is swallowed wherever it lands.
          style={{ touchAction: 'pan-y' }}
          {...swipe}
          className={cn(
            'fixed inset-0 z-50 flex flex-col bg-card text-card-foreground',
            'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[90dvh] sm:w-[calc(100%-4rem)] sm:max-w-3xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-panel sm:border sm:border-border sm:shadow-overlay',
          )}
        >
          <header className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2">
            <DialogPrimitive.Title className="min-w-0 truncate text-lg font-semibold">{title}</DialogPrimitive.Title>
            <div className="flex shrink-0 items-center gap-2">
              {showNav ? (
                <span className="text-sm text-muted-foreground">
                  {D.position.replace('{index}', String(position.index)).replace('{total}', String(position.total))}
                </span>
              ) : null}
              <DialogPrimitive.Close className="inline-flex size-11 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground">
                <X className="size-5" aria-hidden />
                <span className="sr-only">{D.close}</span>
              </DialogPrimitive.Close>
            </div>
          </header>
          <DialogPrimitive.Description className="sr-only">{D.dialogDescription}</DialogPrimitive.Description>

          <div
            key={itemKey}
            data-testid="profile-sheet-body"
            data-vt-card=""
            data-direction={direction ?? undefined}
            // Scrollable region: focusable so keyboard users can scroll it even when it holds no control (axe
            // scrollable-region-focusable).
            role="region"
            aria-label={D.body}
            tabIndex={0}
            className="min-h-0 flex-1 overflow-y-auto p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {children}
          </div>

          {actions || showNav ? (
            <footer className="flex flex-col gap-3 border-t border-divider px-4 py-3">
              {actions ? (
                <section aria-label={D.actions} key={itemKey}>
                  {actions}
                </section>
              ) : null}
              {showNav ? (
                <nav aria-label={D.listNav} className="flex items-center justify-between gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={onPrevious} disabled={!onPrevious}>
                    <ChevronLeft aria-hidden />
                    {D.previous}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={onNext} disabled={!onNext}>
                    {D.next}
                    <ChevronRight aria-hidden />
                  </Button>
                </nav>
              ) : null}
            </footer>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
