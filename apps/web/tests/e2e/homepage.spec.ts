// E39 (T1205): the homepage stays readable with reduced motion and with JavaScript off. Parallax is CSS-only and
// guarded by prefers-reduced-motion + min-width 1024 px, so the drift layers must have no transform; without JS the
// page is server-rendered and must still show every section, link and the hero alt text.
import { expect, test, type Page } from '@playwright/test';

const SECTIONS = ['inicio', 'que-es', 'como-funciona', 'funciones', 'propinas'] as const;
const HERO_ALT = 'Equipo de un restaurante puertorriqueño preparando el salón para el servicio.';
const WIDTHS = [360, 768, 1280] as const;

async function expectSectionsAndCtas(page: Page) {
  for (const id of SECTIONS) {
    const section = page.locator(`#${id}`);
    await expect(section).toBeAttached();
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeVisible();
  }
  const hero = page.locator('#inicio');
  await expect(hero.locator('a[href="/login"]').first()).toHaveAttribute('href', '/login');
  await expect(hero.locator('a[href="/gigs"]').first()).toHaveAttribute('href', '/gigs');
  await expect(page.locator('#inicio img').first()).toHaveAttribute('alt', HERO_ALT);
}

test.describe('E39 homepage readable with reduced motion and without JavaScript', () => {
  test('E39 homepage readable with reduced motion and without JavaScript', async ({ browser }) => {
    // (a) reduced motion, JavaScript on: parallax must be off and nothing may overflow sideways.
    const reduced = await browser.newContext({ reducedMotion: 'reduce' });
    const reducedPage = await reduced.newPage();
    try {
      await reducedPage.goto('/');
      await expectSectionsAndCtas(reducedPage);
      const transforms = await reducedPage.locator('[data-parallax]').evaluateAll((els) =>
        els.map((el) => ({ layer: el.getAttribute('data-parallax'), transform: getComputedStyle(el).transform })),
      );
      expect(transforms.length).toBeGreaterThan(0);
      for (const { layer, transform } of transforms) expect(transform, `layer ${layer}`).toBe('none');

      for (const width of WIDTHS) {
        await reducedPage.setViewportSize({ width, height: 800 });
        await reducedPage.goto('/');
        const { scroll, inner } = await reducedPage.evaluate(() => ({
          scroll: document.scrollingElement!.scrollWidth,
          inner: window.innerWidth,
        }));
        expect(scroll, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(inner);
      }
    } finally {
      await reduced.close();
    }

    // (b) JavaScript disabled: the server-rendered page carries every section, CTA and the alt text.
    const noJs = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJs.newPage();
    try {
      for (const width of WIDTHS) {
        await noJsPage.setViewportSize({ width, height: 800 });
        await noJsPage.goto('/');
        await expectSectionsAndCtas(noJsPage);
      }
    } finally {
      await noJs.close();
    }
  });
});
