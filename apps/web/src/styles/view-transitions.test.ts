import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const css = read('./view-transitions.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first `@media <query> { ... }` block (brace-counted). */
function mediaBlock(query: string): string {
  const start = css.indexOf(`@media ${query} {`);
  if (start === -1) return '';
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return '';
}

/** The declarations of the first rule whose selector list contains `selector`. */
function rule(selector: string, source = css): string {
  const at = source.indexOf(selector);
  if (at === -1) return '';
  return source.slice(source.indexOf('{', at) + 1, source.indexOf('}', at));
}

describe('view transitions stylesheet (T1811)', () => {
  it('is loaded by the root layout after global.css', () => {
    const layout = read('../app/layout.tsx');
    expect(layout).toContain("import '../styles/view-transitions.css';");
    expect(layout.indexOf('view-transitions.css')).toBeGreaterThan(layout.indexOf('global.css'));
  });

  it('reduced motion: every view-transition pseudo-element finishes at once', () => {
    const reduce = mediaBlock('(prefers-reduced-motion: reduce)');
    for (const pseudo of ['group', 'image-pair', 'old', 'new']) expect(reduce).toContain(`::view-transition-${pseudo}(*)`);
    expect(reduce).toContain('animation-duration: 0s !important');
    expect(reduce).toContain('animation-delay: 0s !important');
  });

  it('times come from the T1810 motion tokens only', () => {
    expect(css).not.toMatch(/\d+m?s\b(?![^;]*!important)/);
    expect(css).toMatch(/var\(--motion-duration-(fast|base|slow)\)/);
    expect(css).toMatch(/var\(--motion-ease-emphasized-in\)/);
    expect(css).toMatch(/var\(--motion-ease-emphasized-out\)/);
  });

  it('the sidebar, the mobile top bar and the public header have their own names and do not animate', () => {
    expect(rule('.vt-app-sidebar')).toContain('view-transition-name: app-sidebar');
    expect(rule('.vt-app-topbar')).toContain('view-transition-name: app-topbar');
    expect(rule('.vt-site-header')).toContain('view-transition-name: site-header');
    expect(rule('::view-transition-group(app-sidebar)')).toContain('animation: none');
    expect(rule('::view-transition-old(app-sidebar)')).toContain('display: none');
  });

  it('pages: old content fades out, new content fades in', () => {
    expect(rule('::view-transition-old(.page-exit)')).toContain('vt-fade-out');
    expect(rule('::view-transition-new(.page-enter)')).toContain('vt-fade-in');
  });

  it('sheet: slide up on mobile, scale + fade from sm up', () => {
    expect(rule(":root[data-detail-vt='open']::view-transition-new(detail-sheet)")).toContain('vt-sheet-up');
    const desktop = mediaBlock('(min-width: 640px)');
    expect(rule(":root[data-detail-vt='open']::view-transition-new(detail-sheet)", desktop)).toContain('vt-scale-in');
    expect(rule(":root[data-detail-vt='close']::view-transition-old(detail-sheet)", desktop)).toContain('vt-scale-out');
  });

  it('Siguiente brings the new card in from the right, Anterior from the left', () => {
    expect(rule(":root[data-detail-vt='next']::view-transition-new(detail-card)")).toContain('--vt-card-offset: 32px');
    expect(rule(":root[data-detail-vt='next']::view-transition-old(detail-card)")).toContain('--vt-card-offset: -32px');
    expect(rule(":root[data-detail-vt='previous']::view-transition-new(detail-card)")).toContain('--vt-card-offset: -32px');
  });

  it('the photo carousel is not a transition participant (its own slide is a transform transition)', () => {
    expect(css).not.toMatch(/carousel/i);
  });
});
