// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen, within } from '@testing-library/react';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { COMPANY_INFO } from 'constants/companyInfo';
import { HomeStory } from './HomeStory';
import { splitAccent } from './Hero';
import { HOME_LINKS, HOME_SECTIONS } from './links';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '../../app');
const publicDir = path.resolve(here, '../../../public');

/** Every URL path served by a page.tsx under src/app (route groups dropped, dynamic segments kept as `[x]`). */
function appRoutes(dir = appDir, segments: string[] = []): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      const next = /^\(.*\)$/.test(entry) ? segments : [...segments, entry];
      out.push(...appRoutes(full, next));
    } else if (/^page\.(tsx|ts|jsx|js)$/.test(entry)) {
      out.push(`/${segments.join('/')}`);
    }
  }
  return out;
}

function sectionIds(container: HTMLElement) {
  return [...container.querySelectorAll('section[id]')].map((s) => s.id);
}

afterEach(() => cleanup());

describe('HomeStory sections', () => {
  it('renders the story in order with the expected anchors and scroll margins', () => {
    const { container } = render(<HomeStory />);
    expect(HOME_SECTIONS).toEqual(['inicio', 'que-es', 'como-funciona', 'funciones', 'propinas']);
    expect(sectionIds(container)).toEqual([...HOME_SECTIONS]);
    for (const id of HOME_SECTIONS) {
      const section = container.querySelector(`#${id}`)!;
      expect(section).toHaveClass('scroll-mt-20');
      // Each section is a landmark named by its own heading.
      const headingId = section.getAttribute('aria-labelledby')!;
      expect(['H1', 'H2']).toContain(section.querySelector(`#${headingId}`)?.tagName);
    }
    // The closing band comes last.
    const sections = container.querySelectorAll('section');
    expect(within(sections[sections.length - 1] as HTMLElement).getByRole('heading', { level: 2 })).toHaveTextContent(
      COMPANY_INFO.tagline,
    );
  });

  it('uses the existing copy for each section, in reading order', () => {
    render(<HomeStory />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([
      `¿Qué es ${COMPANY_INFO.name}?`,
      esPR.about.howTitle,
      esPR.home.featuresTitle,
      esPR.home.tipsTitle,
      COMPANY_INFO.tagline,
    ]);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(esPR.home.title);
    expect(screen.getByText(COMPANY_INFO.description)).toBeInTheDocument();
    const steps = within(document.getElementById('como-funciona')!).getAllByRole('listitem');
    expect(steps.map((li) => li.querySelector('p')!.textContent)).toEqual([
      esPR.about.steps.one,
      esPR.about.steps.two,
      esPR.about.steps.three,
    ]);
    for (const key of ['schedule', 'shifts', 'gigs', 'availability'] as const) {
      expect(screen.getByText(esPR.home.features[`${key}Title`])).toBeInTheDocument();
    }
  });

  it('puts one flag-red accent word on the headline', () => {
    expect(splitAccent('Turnos para tu restaurante')).toEqual(['Turnos para tu ', 'restaurante']);
    expect(splitAccent('Hola')).toEqual(['', 'Hola']);
    render(<HomeStory />);
    const accents = screen.getByRole('heading', { level: 1 }).querySelectorAll('.text-flag');
    expect(accents).toHaveLength(1);
  });
});

describe('HomeStory links', () => {
  it('sends the primary action to sign-in and the secondary to the gigs board', () => {
    render(<HomeStory />);
    const hero = document.getElementById('inicio')!;
    expect(within(hero).getByRole('link', { name: esPR.home.ctaRestaurants })).toHaveAttribute('href', HOME_LINKS.signIn);
    expect(within(hero).getByRole('link', { name: esPR.home.ctaWorkers })).toHaveAttribute('href', HOME_LINKS.gigs);
    expect(screen.getByRole('link', { name: new RegExp(esPR.home.ctaSecondary) })).toHaveAttribute('href', HOME_LINKS.about);
  });

  it('only links to routes that exist in the app', () => {
    const routes = appRoutes();
    expect(routes).toEqual(expect.arrayContaining(['/', '/login', '/gigs', '/about']));
    render(<HomeStory />);
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href')!);
    expect(hrefs.length).toBeGreaterThanOrEqual(5);
    for (const href of hrefs) {
      expect(routes, href).toContain(href);
    }
  });
});

describe('HomeStory hero image', () => {
  it('has the Spanish alt text, explicit dimensions and is the only prioritized image', () => {
    render(<HomeStory />);
    const img = screen.getByRole('img', { name: esPR.home.heroAlt });
    expect(esPR.home.heroAlt).toBe('Equipo de un restaurante puertorriqueño preparando el salón para el servicio.');
    expect(img).toHaveAttribute('width', '1536');
    expect(img).toHaveAttribute('height', '1024');
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img.getAttribute('fetchpriority') ?? img.getAttribute('fetchPriority')).toBe('high');
    // Every <img> on the page is the hero: decorative art is inline SVG, hidden from assistive technology.
    expect(document.querySelectorAll('img')).toHaveLength(1);
  });

  it('serves AVIF and WebP sources that exist in public/brand', () => {
    render(<HomeStory />);
    const sources = [...document.querySelectorAll('picture source')];
    expect(sources.map((s) => s.getAttribute('type'))).toEqual(['image/avif', 'image/webp']);
    const files = [
      ...sources.flatMap((s) => s.getAttribute('srcset')!.split(',').map((c) => c.trim().split(' ')[0]!)),
      document.querySelector('picture img')!.getAttribute('src')!,
    ];
    expect(files).toHaveLength(7);
    for (const file of files) {
      expect(existsSync(path.join(publicDir, file)), file).toBe(true);
    }
  });
});

describe('HomeStory parallax', () => {
  it('marks only decorative layers; text, actions and sample UI are outside them', () => {
    render(<HomeStory />);
    const layers = [...document.querySelectorAll<HTMLElement>('[data-parallax]')];
    expect(layers.map((l) => l.dataset.parallax)).toEqual(['backdrop', 'foreground', 'tile']);
    for (const layer of layers) {
      // No motion in markup: classes are inert hooks for home.css, no inline transform or Tailwind animation.
      expect(layer.getAttribute('style')).toBeNull();
      expect(layer.className).not.toMatch(/translate|animate-|transform/);
      expect(layer.querySelector('a, button, h1, h2, h3, p, table')).toBeNull();
    }
    // The foreground and tile layers are hidden from assistive technology; the backdrop holds only the hero image.
    expect(layers[1]!.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(layers[2]!.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(layers[0]!.querySelectorAll('img')).toHaveLength(1);
    // No ancestor is a scroll container (overflow hidden/auto/scroll), which would capture the view() timeline.
    for (const layer of layers) {
      for (let el = layer.parentElement; el; el = el.parentElement) {
        expect(el.className, layer.dataset.parallax).not.toMatch(/overflow(-[xy])?-(hidden|auto|scroll)/);
      }
    }
    // No element on the page carries an inline transform.
    expect(document.querySelector('[style*="transform"]')).toBeNull();
  });

  it('only moves layers inside the supports + reduced-motion + min-width guard, within the distance limits', () => {
    const css = readFileSync(path.join(here, 'home.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

    /** Index of the brace that closes the block opened by the first `{` after `from`. */
    function blockEnd(start: number): number {
      let depth = 0;
      for (let i = css.indexOf('{', start); i < css.length; i++) {
        if (css[i] === '{') depth++;
        if (css[i] === '}' && --depth === 0) return i;
      }
      throw new Error('unbalanced CSS');
    }

    const supports = css.indexOf('@supports (animation-timeline: view())');
    const media = css.indexOf('@media (prefers-reduced-motion: no-preference) and (min-width: 1024px)');
    expect(supports).toBeGreaterThanOrEqual(0);
    expect(media).toBeGreaterThan(supports);
    const mediaEnd = blockEnd(media);
    expect(mediaEnd).toBeLessThan(blockEnd(supports));

    // Every motion declaration sits inside the guard. The @supports condition is blanked out first (same length,
    // so indexes stay valid) because it names animation-timeline itself.
    const condition = '(animation-timeline: view())';
    const scan = css.replace(`@supports ${condition}`, `@supports ${' '.repeat(condition.length)}`);
    const guardStart = css.indexOf('{', media);
    for (const m of scan.matchAll(/transform|animation|@keyframes|will-change/g)) {
      expect(m.index! > guardStart && m.index! < mediaEnd, `"${m[0]}" at ${m.index} is outside the guard`).toBe(true);
    }
    // Transform only (no top/left/margin animation) and bounded distances.
    const limits: Record<string, number> = { backdrop: 20, foreground: 36, tile: 16 };
    for (const [layer, max] of Object.entries(limits)) {
      const kf = css.indexOf(`@keyframes home-drift-${layer}`);
      expect(kf, layer).toBeGreaterThan(0);
      const body = css.slice(kf, blockEnd(kf));
      const offsets = [...body.matchAll(/translate3d\(0, (-?\d+)(?:px)?, 0\)/g)].map((x) => Math.abs(Number(x[1])));
      expect(offsets.length, layer).toBe(2);
      expect(Math.max(...offsets), layer).toBeLessThanOrEqual(max);
      expect(body).not.toMatch(/\b(top|left|right|bottom|margin|height|width)\s*:/);
    }
    expect(css).toMatch(/animation-timeline:\s*view\(\)/);
  });
});

describe('HomeStory claims', () => {
  it('states that tips are handled outside the app, with the three policies and a sample hourly rate', () => {
    render(<HomeStory />);
    const tips = document.getElementById('propinas')!;
    expect(within(tips).getByText(esPR.gigs.tipsOutsideApp)).toBeInTheDocument();
    for (const key of ['pozoComun', 'individuales', 'sinPropinas'] as const) {
      expect(within(tips).getByText(esPR.home.tipPolicies[key].name)).toBeInTheDocument();
    }
    expect(within(tips).getByText(`$15.00${esPR.gigs.perHour}`)).toBeInTheDocument();
  });

  it('labels every sample as an example and promises no earnings', () => {
    render(<HomeStory />);
    expect(screen.getAllByText(esPR.home.sample.label).length).toBeGreaterThanOrEqual(2);
    const text = document.body.textContent!;
    expect(text).not.toContain(esPR.gigs.estimatedPay);
    expect(text).not.toMatch(/garantiza|ganar[aá]s|ingresos garantizados/i);
  });
});
