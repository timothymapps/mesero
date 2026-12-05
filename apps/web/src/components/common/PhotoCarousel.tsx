'use client';

// Photo carousel for "Ver detalles" and the public restaurant page (T1702): swipe, arrows, dots and ←/→, with alt text
// on every photo and a polite live region that says "Foto 2 de 3". Its gestures stay inside it: the root carries
// `data-swipe-ignore` (ProfileSheet does not treat a photo swipe as a list swipe) and arrow keys stop here.
import { useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { esPR } from '@mesero/ui/i18n';
import { cn } from 'lib/utils';
import { Avatar } from './Avatar';
import { useSwipe } from './swipe';

export type CarouselPhoto = { src: string; alt: string };

const C = esPR.common.details.carousel;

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
      <div className={cn('flex aspect-[4/3] w-full items-center justify-center rounded-panel bg-muted', className)}>
        <Avatar src={null} name={name} size={96} shape={fallbackShape} />
      </div>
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

  return (
    <section
      data-swipe-ignore=""
      aria-roledescription={C.roleDescription}
      aria-label={C.label.replace('{name}', name)}
      tabIndex={multiple ? 0 : undefined}
      onKeyDown={multiple ? onKeyDown : undefined}
      className={cn('relative w-full select-none overflow-hidden rounded-panel bg-muted', className)}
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
            className="absolute left-2 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-ink shadow-soft disabled:opacity-40"
          >
            <ChevronLeft className="size-5" aria-hidden />
            <span className="sr-only">{C.previous}</span>
          </button>
          <button
            type="button"
            onClick={() => go(current + 1)}
            disabled={current === total - 1}
            className="absolute right-2 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-ink shadow-soft disabled:opacity-40"
          >
            <ChevronRight className="size-5" aria-hidden />
            <span className="sr-only">{C.next}</span>
          </button>
          <div className="absolute inset-x-0 bottom-1 flex justify-center gap-1">
            {photos.map((photo, i) => (
              <button
                key={`dot-${photo.src}-${i}`}
                type="button"
                onClick={() => go(i)}
                aria-current={i === current ? 'true' : undefined}
                className="inline-flex size-8 items-center justify-center"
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
  );
}
