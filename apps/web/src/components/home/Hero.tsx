import Link from 'next/link';
import { preload } from 'react-dom';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { HibiscusTile } from './Ornaments';
import { HOME_LINKS, SECTION_CLASS } from './links';

// Built by scripts/brand/hero-images.mjs (AVIF + WebP; the source is 1536 px wide, so the "1600" size is 1536).
const HERO_WIDTHS = [640, 960, 1536] as const;
export const HERO_SIZE = { width: 1536, height: 1024 } as const;
const srcSet = (ext: 'avif' | 'webp') => HERO_WIDTHS.map((w) => `/brand/hero-${w}.${ext} ${w}w`).join(', ');
// The art column is 55% of the 80rem container from lg up, full width below.
const HERO_SIZES = '(min-width: 1280px) 680px, (min-width: 1024px) 55vw, 100vw';

/** Splits the headline so its last word can carry the flag-red accent (style guide: one red accent word). */
export function splitAccent(title: string): [string, string] {
  const i = title.trimEnd().lastIndexOf(' ');
  return i < 0 ? ['', title] : [title.slice(0, i + 1), title.slice(i + 1)];
}

export function Hero() {
  const t = esPR.home;
  const [lead, accent] = splitAccent(t.title);

  // The hero is the page's LCP image: preload the AVIF set (browsers without AVIF skip a typed preload and fetch
  // the WebP <source> instead). React does not auto-preload an <img> inside <picture>, so this is the only preload.
  preload(`/brand/hero-960.avif`, {
    as: 'image',
    type: 'image/avif',
    imageSrcSet: srcSet('avif'),
    imageSizes: HERO_SIZES,
    fetchPriority: 'high',
  });

  return (
    <section id="inicio" aria-labelledby="inicio-titulo" className={`${SECTION_CLASS} overflow-x-clip bg-canvas`}>
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-6 pb-16 pt-10 sm:pt-14 lg:grid-cols-[45fr_55fr] lg:gap-12 lg:px-8 lg:py-20">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-ink">{t.eyebrow}</p>
          <span aria-hidden="true" className="mt-3 block h-1 w-12 rounded-full bg-flag" />
          <h1
            id="inicio-titulo"
            className="mt-6 font-display text-4xl font-[650] leading-[1.05] tracking-tight text-ink sm:text-5xl lg:text-6xl"
          >
            {lead}
            <span className="text-flag">{accent}</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-muted-foreground">{t.subtitle}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild variant="marketing" size="lg" className="w-full sm:w-auto">
              <Link href={HOME_LINKS.signIn}>{t.ctaRestaurants}</Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="w-full sm:w-auto">
              <Link href={HOME_LINKS.gigs}>{t.ctaWorkers}</Link>
            </Button>
          </div>
        </div>

        <div className="relative">
          {/* Arched frame that clips the art; the art is 24 px taller than the frame so its drift (≤ 20 px, see
              home.css) never shows an empty edge. overflow-clip, not hidden: a hidden box is a scroll container and would
              capture the layer's view() timeline. Static unless the reduced-motion-safe CSS turns the drift on. */}
          <div className="relative aspect-[4/3] overflow-clip rounded-panel rounded-tl-[6rem] bg-muted shadow-soft lg:rounded-tl-[10rem]">
            <div data-parallax="backdrop" className="home-drift-backdrop absolute inset-x-0 -bottom-6 top-0">
              <picture>
                <source type="image/avif" srcSet={srcSet('avif')} sizes={HERO_SIZES} />
                <source type="image/webp" srcSet={srcSet('webp')} sizes={HERO_SIZES} />
                {/* Plain <img>: the AVIF/WebP set is pre-built, so next/image would only re-encode it. */}
                <img
                  src="/brand/hero-960.webp"
                  alt={t.heroAlt}
                  width={HERO_SIZE.width}
                  height={HERO_SIZE.height}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  className="h-full w-full object-cover object-[60%_50%]"
                />
              </picture>
            </div>
          </div>
          <div
            aria-hidden="true"
            data-parallax="foreground"
            className="home-drift-foreground pointer-events-none absolute -bottom-8 -left-3 w-20 drop-shadow-sm sm:-left-6 sm:w-28"
          >
            <HibiscusTile className="h-auto w-full" />
          </div>
        </div>
      </div>
    </section>
  );
}
