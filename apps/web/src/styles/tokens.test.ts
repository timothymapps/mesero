import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { brand, cssVariables, hexToChannels, status } from './tokens';

const css = readFileSync(fileURLToPath(new URL('./global.css', import.meta.url)), 'utf8');
const tailwindConfig = readFileSync(fileURLToPath(new URL('../../tailwind.config.ts', import.meta.url)), 'utf8');

/** WCAG 2.x relative luminance of a `#RRGGBB` colour. */
function luminance(hex: string): number {
  const linear = (i: number) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Every text/background pair the brand components use (components/ui, components/common, the root layout).
const TEXT_PAIRS: ReadonlyArray<[name: string, fg: string, bg: string]> = [
  ['body ink on canvas', brand.ink, brand.canvas],
  ['ink on surface (cards, inputs, menus)', brand.ink, brand.surface],
  ['ink on warm (secondary, accent hover, tabs)', brand.ink, brand.warm],
  ['muted ink on canvas', brand.muted, brand.canvas],
  ['muted ink on surface (help text, placeholders)', brand.muted, brand.surface],
  ['muted ink on warm (tab list, menu labels)', brand.muted, brand.warm],
  ['white on cobalt (primary button)', brand.surface, brand.cobalt],
  ['white on cobalt hover', brand.surface, brand.cobaltHover],
  ['white on flag red (marketing / destructive button)', brand.surface, brand.flag],
  ['white on red hover', brand.surface, brand.flagHover],
  ['white on ink (tooltip)', brand.surface, brand.ink],
  ['cobalt link on canvas', brand.cobalt, brand.canvas],
  ['cobalt link on surface', brand.cobalt, brand.surface],
  ['cobalt link on warm', brand.cobalt, brand.warm],
  ['error text (flag red) on surface', brand.flag, brand.surface],
  ['error text (flag red) on canvas', brand.flag, brand.canvas],
  ['flag red menu item on surface', brand.flag, brand.surface],
  ['Abierto pill', status.open.fg, status.open.bg],
  ['Confirmado pill', status.confirmed.fg, status.confirmed.bg],
  ['Pendiente pill', status.pending.fg, status.pending.bg],
  ['Cancelado pill', status.cancelled.fg, status.cancelled.bg],
  ['ink on Abierto background (scheduler shift blocks)', brand.ink, status.open.bg],
  ['muted ink on warm (scheduler cancelled blocks)', brand.muted, brand.warm],
  ['white on flag red (scheduler confirm button)', brand.surface, brand.flag],
];

// Non-text UI parts (WCAG 1.4.11): control borders and the focus outline against what surrounds them.
const UI_PAIRS: ReadonlyArray<[name: string, fg: string, bg: string]> = [
  ['control border on surface', brand.control, brand.surface],
  ['control border on canvas', brand.control, brand.canvas],
  ['focus outline (cobalt) on canvas', brand.cobalt, brand.canvas],
  ['focus outline (cobalt) on surface', brand.cobalt, brand.surface],
  ['focus outline (cobalt) on warm', brand.cobalt, brand.warm],
  ['outline button border (ink) on surface', brand.ink, brand.surface],
];

describe('brand tokens', () => {
  it('global.css declares every token with the same value as tokens.ts', () => {
    const declared = Object.fromEntries(
      [...css.matchAll(/--([a-z-]+):\s*(\d+ \d+ \d+);/g)].map((m) => [m[1], m[2]]),
    );
    const expected = Object.fromEntries(Object.entries(cssVariables).map(([k, hex]) => [k, hexToChannels(hex)]));
    expect(declared).toEqual(expected);
  });

  it('tailwind.config.ts only references declared variables', () => {
    const used = [...tailwindConfig.matchAll(/\bv\('([a-z-]+)'\)/g)].map((m) => m[1] ?? '');
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((name) => !(name in cssVariables))).toEqual([]);
  });

  it('the scheduler widget (packages/scheduler-ui) uses the same tokens, with matching fallbacks', () => {
    const schedulerCss = readFileSync(
      fileURLToPath(new URL('../../../../packages/scheduler-ui/src/styles.css', import.meta.url)),
      'utf8',
    );
    const refs = [...schedulerCss.matchAll(/var\(--([a-z-]+), (\d+ \d+ \d+)\)/g)].map((m) => [m[1] ?? '', m[2]]);
    expect(refs.length).toBeGreaterThan(10);
    const wrong = refs.filter(([name, channels]) => {
      const hex = cssVariables[name ?? ''];
      return hex === undefined || hexToChannels(hex) !== channels;
    });
    expect(wrong).toEqual([]);
  });

  it.each(TEXT_PAIRS)('text contrast ≥ 4.5:1 — %s', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PAIRS)('non-text contrast ≥ 3:1 — %s', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it('computes the WCAG reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });
});
