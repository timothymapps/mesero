// T1811: page and "Ver detalles" transitions with View Transitions, with motion and with reduced motion. Both runs
// must reach the same end state with no console errors. Counts document.startViewTransition calls through an init
// script: React calls it for page navigations; lib/view-transition.ts calls it for the sheet, except under reduced
// motion. The sheet tests skip when the board has fewer than two gigs in this environment.
import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    __vtCalls?: number;
  }
}

/** Wraps document.startViewTransition (when the browser has it) to count calls; behaviour is unchanged. */
async function countViewTransitions(page: Page) {
  await page.addInitScript(() => {
    window.__vtCalls = 0;
    const original = (document as { startViewTransition?: unknown }).startViewTransition;
    if (typeof original !== 'function') return;
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      writable: true,
      value(this: Document, ...args: unknown[]) {
        window.__vtCalls = (window.__vtCalls ?? 0) + 1;
        return (original as (...a: unknown[]) => unknown).apply(this, args);
      },
    });
  });
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

const vtCalls = (page: Page) => page.evaluate(() => window.__vtCalls ?? 0);
const settled = (page: Page) => page.waitForFunction(() => !document.documentElement.hasAttribute('data-detail-vt'));

for (const motion of ['no-preference', 'reduce'] as const) {
  test.describe(`view transitions, reduced motion: ${motion} (T1811)`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await countViewTransitions(page);
    });

    test(`navigating between public pages lands on the new page (${motion})`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      const link = page.locator('main a[href="/gigs"]:visible').first();
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(/\/gigs$/);
      await expect(page.locator('main h1').first()).toBeVisible();
      // The header (vt-site-header) is still there and the old page is gone: one <main>.
      await expect(page.locator('header.vt-site-header')).toBeVisible();
      await expect(page.locator('main')).toHaveCount(1);
      // Back keeps working (history navigation is not animated).
      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('main a[href="/gigs"]:visible').first()).toBeVisible();
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test(`"Ver detalles" on /gigs: open, Siguiente, Esc (${motion})`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/gigs');
      const triggers = page.getByRole('button', { name: /^Ver detalles/ });
      test.skip((await triggers.count()) < 2, 'fewer than two gigs on the board');
      const trigger = triggers.first();
      const before = await vtCalls(page);

      await trigger.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(/[?&]detalle=/);
      // Two gigs can share a title (same position and restaurant); the sheet body differs (day, time).
      const firstBody = await dialog.getByTestId('profile-sheet-body').textContent();
      const firstUrl = page.url();
      await settled(page);

      const next = dialog.getByRole('button', { name: 'Siguiente' });
      await expect(next).toBeEnabled();
      await next.click();
      await expect(page).not.toHaveURL(firstUrl);
      await expect(page).toHaveURL(/[?&]detalle=/);
      await expect(dialog.getByTestId('profile-sheet-body')).toHaveAttribute('data-direction', 'next');
      await expect(dialog.getByTestId('profile-sheet-body')).not.toHaveText(firstBody ?? '');
      await settled(page);
      // The card is in place (no leftover offset or opacity) once the transition is over.
      const style = await dialog.getByTestId('profile-sheet-body').evaluate((el) => {
        const cs = getComputedStyle(el);
        return { opacity: cs.opacity, transform: cs.transform };
      });
      expect(style).toEqual({ opacity: '1', transform: 'none' });

      const calls = (await vtCalls(page)) - before;
      const supported = await page.evaluate(() => 'startViewTransition' in document);
      if (motion === 'reduce' || !supported) expect(calls).toBe(0);
      else expect(calls).toBeGreaterThanOrEqual(2); // open + Siguiente

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(page).not.toHaveURL(/[?&]detalle=/);
      await settled(page);
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test(`a ?detalle= link opens the sheet without a transition (${motion})`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/gigs');
      const trigger = page.getByRole('button', { name: /^Ver detalles/ }).first();
      test.skip((await trigger.count()) === 0, 'no gigs on the board');
      const id = await trigger.getAttribute('data-detail-trigger');
      await page.goto(`/gigs?detalle=${id}`);
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.hasAttribute('data-detail-vt'))).toBe(false);
      expect(await vtCalls(page)).toBe(0);
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}
