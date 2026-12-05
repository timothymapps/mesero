'use client';

// "Ver menú" (T1702): opens the restaurant's menu photo full size, with zoom. A click (or tap) on the image toggles
// zoom at that point, two fingers pinch, and Acercar / Alejar are the button equivalents. The zoomed image scrolls
// inside its frame. Opened from ProfileSheet it is a nested dialog: Esc closes this one first.
import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X, ZoomIn, ZoomOut } from 'lucide-react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';

const M = esPR.common.details.menu;
const MIN_SCALE = 1;
const MAX_SCALE = 4;
const CLICK_SCALE = 2.5;

const clamp = (value: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

export function MenuButton({ menuUrl, restaurantName }: { menuUrl: string; restaurantName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button variant="outline" size="sm">
          {M.open}
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-ink/80" />
        <DialogPrimitive.Content
          // Gestures here are about the menu image: a list swipe must not see them (React events bubble through portals).
          data-swipe-ignore=""
          className="fixed inset-0 z-[60] flex flex-col bg-ink text-white"
        >
          <header className="flex items-center justify-between gap-2 p-2">
            <DialogPrimitive.Title className="px-2 text-base font-semibold">
              {M.title.replace('{name}', restaurantName)}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close className="inline-flex size-11 items-center justify-center rounded-control hover:bg-white/10">
              <X className="size-5" aria-hidden />
              <span className="sr-only">{esPR.common.close}</span>
            </DialogPrimitive.Close>
          </header>
          <DialogPrimitive.Description className="sr-only">{M.hint}</DialogPrimitive.Description>
          <ZoomableImage src={menuUrl} alt={M.alt.replace('{name}', restaurantName)} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** The image at `scale` × the frame width, scrolled so the point under the click or pinch stays put. */
export function ZoomableImage({ src, alt }: { src: string; alt: string }) {
  const [scale, setScale] = useState(MIN_SCALE);
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const pinched = useRef(false);

  /** Zoom to `next`, keeping the frame point (fx, fy) over the same spot of the image. */
  function zoomTo(next: number, fx?: number, fy?: number) {
    const el = frame.current;
    const target = clamp(next);
    if (el && fx !== undefined && fy !== undefined) {
      const ratio = target / scale;
      const left = (el.scrollLeft + fx) * ratio - fx;
      const top = (el.scrollTop + fy) * ratio - fy;
      requestAnimationFrame(() => el.scrollTo?.({ left, top }));
    }
    setScale(target);
  }

  function framePoint(clientX: number, clientY: number): [number, number] {
    const rect = frame.current?.getBoundingClientRect();
    return rect ? [clientX - rect.left, clientY - rect.top] : [0, 0];
  }

  function onClick(event: MouseEvent<HTMLImageElement>) {
    if (pinched.current) {
      pinched.current = false;
      return;
    }
    const [fx, fy] = framePoint(event.clientX, event.clientY);
    zoomTo(scale > MIN_SCALE ? MIN_SCALE : CLICK_SCALE, fx, fy);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale };
    }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size !== 2 || !pinch.current) return;
    const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const [fx, fy] = framePoint((a.x + b.x) / 2, (a.y + b.y) / 2);
    pinched.current = true;
    zoomTo((pinch.current.scale * distance) / pinch.current.distance, fx, fy);
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }

  const zoomed = scale > MIN_SCALE;
  return (
    <>
      <div
        ref={frame}
        data-testid="menu-frame"
        className="relative min-h-0 flex-1 overflow-auto"
        // One finger pans the zoomed image natively; the browser's own pinch-zoom is left to the handlers above.
        style={{ touchAction: 'pan-x pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        {/* Upload route: next.config has no image remotePatterns, so a plain img is used. */}
        <img
          src={src}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          onClick={onClick}
          data-scale={scale}
          style={{ width: `${scale * 100}%`, maxWidth: 'none' }}
          className={`mx-auto block h-auto ${zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
        />
      </div>
      <footer className="flex items-center justify-center gap-2 p-3">
        <p className="sr-only" aria-live="polite">
          {`${Math.round(scale * 100)} %`}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => zoomTo(scale - 0.5)} disabled={scale <= MIN_SCALE}>
          <ZoomOut aria-hidden />
          {M.zoomOut}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => zoomTo(scale + 0.5)} disabled={scale >= MAX_SCALE}>
          <ZoomIn aria-hidden />
          {M.zoomIn}
        </Button>
      </footer>
    </>
  );
}
