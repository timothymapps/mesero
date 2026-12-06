'use client';

// Photo carousel for "Ver detalles" and the public restaurant page (T1702): swipe, arrows, dots and ←/→, with alt text
// on every photo and a polite live region that says "Foto 2 de 3". Its gestures stay inside it: the root carries
// `data-swipe-ignore` (ProfileSheet does not treat a photo swipe as a list swipe) and arrow keys stop here.
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { esPR } from '@mesero/ui/i18n';
import { ArchFrame } from 'components/brand/ArchFrame';
import { HibiscusTile } from 'components/brand/HibiscusTile';
import { cn } from 'lib/utils';
import { Avatar } from './Avatar';
import { useSwipe } from './swipe';

export type CarouselPhoto = { src: string; alt: string };

const C = esPR.common.details.carousel;

// T1808: every carousel (photos, initials fallback) sits in the brand frame, so every card looks alike. The arch is
// `sm` on mobile and `md` from the sm breakpoint up, where the sheet becomes a dialog. The hibiscus overlaps the frame's
// bottom-left corner from outside the clipping box: it is pointer-events-none and sits clear of the arrows and dots.
const FRAME_ARCH = 'sm:rounded-tl-[4rem]';

function CarouselFrame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('relative w-full', className)}>
      <ArchFrame size="sm" className={cn('w-full', FRAME_ARCH)}>
        {children}
      </ArchFrame>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-2 -left-2 h-14 w-14 drop-shadow-sm sm:-bottom-3 sm:-left-3 sm:h-[4.5rem] sm:w-[4.5rem]"
      >
        <HibiscusTile className="h-full w-full" />
      </div>
    </div>
  );
}

type PhotoCarouselProps = {
  photos: readonly CarouselPhoto[];
  /** Whose photos: used in the region label ("Fotos de Sofía T.") and for the initials when there is no photo. */
  name: string;
  /** Avatar shape when there are no photos: round for a person, square for a restaurant. */
  fallbackShape?: 'circle' | 'square';
  className?: string;
};

export function PhotoCarousel({ photos, name, fallbackShape = 'circle', className }: PhotoCarouselProps) {
  const [index, setIndex] = useState(0);
  const total = photos.length;
  const current = Math.min(index, Math.max(total - 1, 0));
  const go = (next: number) => setIndex(Math.max(0, Math.min(total - 1, next)));
  const swipe = useSwipe({ onSwipe: (direction) => go(direction === 'left' ? current + 1 : current - 1) });

  if (total === 0) {
    return (
      <CarouselFrame className={className}>
        <div className="flex aspect-[4/3] w-full items-center justify-center">
          <Avatar src={null} name={name} size={96} shape={fallbackShape} />
        </div>
      </CarouselFrame>
    );
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    // The keys belong to the carousel, not to the page or the sheet around it.
    event.preventDefault();
    event.stopPropagation();
    go(event.key === 'ArrowRight' ? current + 1 : current - 1);
  };

  const multiple = total > 1;
  const status = C.status.replace('{index}', String(current + 1)).replace('{total}', String(total));

  // Focus rings are inset: the frame clips anything drawn outside its edge, so an outline there would be cut off.
  const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

  return (
    <CarouselFrame className={className}>
      <section
        data-swipe-ignore=""
        aria-roledescription={C.roleDescription}
        aria-label={C.label.replace('{name}', name)}
        tabIndex={multiple ? 0 : undefined}
        onKeyDown={multiple ? onKeyDown : undefined}
        className={cn('relative w-full select-none', multiple && focusRing)}
        style={{ touchAction: 'pan-y' }}
        {...(multiple ? swipe : {})}
      >
        <ul
          className="flex aspect-[4/3] w-full transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(-${current * 100}%)` }}
        >
          {photos.map((photo, i) => (
            <li
              key={`${photo.src}-${i}`}
              className="h-full w-full shrink-0"
              aria-roledescription={C.slideRoleDescription}
              aria-hidden={i === current ? undefined : true}
            >
              {/* Upload route or allow-listed host: next.config has no image remotePatterns, so a plain img is used. */}
              <img
                src={photo.src}
                alt={photo.alt}
                draggable={false}
                loading={i === 0 ? 'eager' : 'lazy'}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </li>
          ))}
        </ul>

        {multiple ? (
          <>
            <button
              type="button"
              onClick={() => go(current - 1)}
              disabled={current === 0}
              className={cn(
                'absolute left-2 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-ink shadow-soft disabled:opacity-40',
                focusRing,
              )}
            >
              <ChevronLeft className="size-5" aria-hidden />
              <span className="sr-only">{C.previous}</span>
            </button>
            <button
              type="button"
              onClick={() => go(current + 1)}
              disabled={current === total - 1}
              className={cn(
                'absolute right-2 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-ink shadow-soft disabled:opacity-40',
                focusRing,
              )}
            >
              <ChevronRight className="size-5" aria-hidden />
              <span className="sr-only">{C.next}</span>
            </button>
            {/* Starts clear of the hibiscus (ends at 48 px on mobile, 60 px from sm), so the tile never covers a dot. */}
            <div className="absolute bottom-1 left-14 right-2 flex justify-center gap-1 sm:left-16">
              {photos.map((photo, i) => (
                <button
                  key={`dot-${photo.src}-${i}`}
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === current ? 'true' : undefined}
                  className={cn('inline-flex size-8 items-center justify-center rounded-full', focusRing)}
                >
                  <span
                    aria-hidden
                    className={cn('block size-2.5 rounded-full ring-1 ring-ink/40', i === current ? 'bg-ink' : 'bg-card/90')}
                  />
                  <span className="sr-only">{C.goTo.replace('{n}', String(i + 1))}</span>
                </button>
              ))}
            </div>
          </>
        ) : null}

        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {status}
        </p>
      </section>
    </CarouselFrame>
  );
}
