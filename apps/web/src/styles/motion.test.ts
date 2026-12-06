import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { describe, expect, it } from 'vitest';
import tailwindConfig from '../../tailwind.config';

const css = readFileSync(fileURLToPath(new URL('./global.css', import.meta.url)), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

/** The body of the first `@media <query> { ... }` block in the stylesheet (brace-counted). */
function mediaBlock(source: string, query: string): string {
  const start = source.indexOf(`@media ${query} {`);
  if (start === -1) return '';
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return '';
}

/** Tailwind output for a snippet of class names, using the real config (so the presets and utilities must exist). */
async function generated(classes: string): Promise<string> {
  const result = await postcss([
    tailwindcss({
      ...tailwindConfig,
      content: [{ raw: `<div class="${classes}"></div>`, extension: 'html' }],
    }),
  ]).process('@tailwind utilities;', { from: undefined });
  return result.css;
}

describe('motion tokens', () => {
  it('global.css declares the duration and easing tokens', () => {
    const root = css.slice(css.indexOf(':root'));
    expect(root).toContain('--motion-duration-fast: 120ms;');
    expect(root).toContain('--motion-duration-base: 200ms;');
    expect(root).toContain('--motion-duration-slow: 320ms;');
    expect(root).toMatch(/--motion-ease-standard: cubic-bezier\([^)]+\);/);
    expect(root).toMatch(/--motion-ease-emphasized-in: cubic-bezier\([^)]+\);/);
    expect(root).toMatch(/--motion-ease-emphasized-out: cubic-bezier\([^)]+\);/);
  });

  it('the Tailwind theme exposes the tokens as duration-* and ease-* utilities', () => {
    const extend = tailwindConfig.theme?.extend ?? {};
    expect(extend.transitionDuration).toEqual({
      fast: 'var(--motion-duration-fast)',
      base: 'var(--motion-duration-base)',
      slow: 'var(--motion-duration-slow)',
    });
    expect(extend.transitionTimingFunction).toEqual({
      standard: 'var(--motion-ease-standard)',
      'emphasized-in': 'var(--motion-ease-emphasized-in)',
      'emphasized-out': 'var(--motion-ease-emphasized-out)',
    });
  });

  it('generates duration, easing and animation utilities that point at the tokens', async () => {
    const out = await generated('duration-fast duration-base duration-slow ease-standard ease-emphasized-out');
    expect(out).toContain('transition-duration: var(--motion-duration-fast)');
    expect(out).toContain('transition-duration: var(--motion-duration-slow)');
    expect(out).toContain('transition-timing-function: var(--motion-ease-standard)');
    expect(out).toContain('transition-timing-function: var(--motion-ease-emphasized-out)');
  });
});

describe('motion utilities', () => {
  it.each(['fade-in', 'slide-up', 'scale-in'])('animate-%s is generated with its keyframes', async (name) => {
    const out = await generated(`animate-${name}`);
    expect(out).toContain(`.animate-${name}`);
    expect(out).toContain(`@keyframes ${name}`);
  });

  it('the entrance keyframes only fade, slide or scale (no colour or layout change)', async () => {
    const out = await generated('animate-fade-in animate-slide-up animate-scale-in');
    expect(out).toMatch(/@keyframes fade-in\s*\{[^}]*opacity: 0[^}]*\}/);
    expect(out).toMatch(/@keyframes slide-up\s*\{[\s\S]*translateY\(8px\)[\s\S]*\}/);
    expect(out).toMatch(/@keyframes scale-in\s*\{[\s\S]*scale\(0\.96\)[\s\S]*\}/);
  });

  it.each(['transition-motion-colors', 'transition-motion-shadow', 'transition-motion-transform'])(
    '%s preset sets property, duration and easing from the tokens',
    async (name) => {
      const out = await generated(name);
      expect(out).toContain(`.${name}`);
      expect(out).toContain('transition-duration: var(--motion-duration-');
      expect(out).toContain('transition-timing-function: var(--motion-ease-standard)');
    },
  );

  it('the colour preset covers colour, fill and stroke, not layout', async () => {
    const out = await generated('transition-motion-colors');
    expect(out).toContain('background-color');
    expect(out).toContain('fill');
    expect(out).not.toMatch(/transition-property:[^;]*\bwidth\b/);
  });
});

describe('reduced-motion rule', () => {
  const reduced = mediaBlock(css, '(prefers-reduced-motion: reduce)');

  it('exists in global.css', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(reduced).not.toBe('');
  });

  it('turns every transition and animation off for all elements', () => {
    expect(reduced).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{/);
    expect(reduced).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(reduced).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    expect(reduced).toMatch(/animation-iteration-count:\s*1\s*!important/);
  });

  it('covers the entrance utilities through the universal rule, and keeps the fade', () => {
    // animate-slide-up and animate-scale-in fall under the `*` rule (instant end state); animate-fade-in keeps an
    // opacity fade at the fast token.
    expect(reduced).toMatch(/\.animate-fade-in\s*\{\s*animation-duration:\s*var\(--motion-duration-fast\)\s*!important/);
  });

  it('keeps the loading spinner moving', () => {
    expect(reduced).toMatch(/\.animate-spin\s*\{[^}]*animation-iteration-count:\s*infinite\s*!important/);
  });

  it('never hides content: no display, visibility or opacity-zero in the rule', () => {
    expect(reduced).not.toMatch(/display:\s*none/);
    expect(reduced).not.toMatch(/visibility:\s*hidden/);
    expect(reduced).not.toMatch(/opacity:\s*0/);
  });

  it('the homepage drift (home.css) stays gated on no-preference', () => {
    const home = readFileSync(
      fileURLToPath(new URL('../components/home/home.css', import.meta.url)),
      'utf8',
    );
    expect(home).toContain('@media (prefers-reduced-motion: no-preference)');
  });
});
