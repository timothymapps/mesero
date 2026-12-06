// T1205: screenshots for owner review (not pixel diffs). PNGs go to apps/web/e2e-artifacts/m12/ (git-ignored).
// Signed-in pages (dashboard, schedule under /dashboard) need a session and are not captured here. The dev-only
// scheduler playground is captured because it is the schedule's public stand-in.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const OUT = fileURLToPath(new URL('../../e2e-artifacts/m12/', import.meta.url));
const PAGES = [
  { path: '/', name: 'home' },
  { path: '/login', name: 'login' },
  { path: '/gigs', name: 'gigs' },
  { path: '/dev/scheduler', name: 'scheduler' },
] as const;
const WIDTHS = [360, 768, 1280] as const;

test.describe('M12 screenshots for owner review (T1205)', () => {
  test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

  for (const { path, name } of PAGES) {
    for (const width of WIDTHS) {
      test(`screenshot ${name} at ${width}px`, async ({ page }, testInfo) => {
        // Only the desktop project writes files: the other projects would overwrite the same names.
        test.skip(testInfo.project.name !== 'desktop', 'captured once, on the desktop project');
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await page.screenshot({ path: `${OUT}${name}-${width}.png`, fullPage: true, animations: 'disabled' });
      });
    }
  }
});

// T1702: the "Ver detalles" sheet, full screen on mobile and a large dialog on desktop. Skipped without gigs.
// T1808: the same case, at 390 px (the brand frame and hibiscus on the photo carousel).
test.describe('"Ver detalles" sheet screenshots (T1702, T1808)', () => {
  test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

  for (const width of [390, 1280] as const) {
    test(`screenshot gig details sheet at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'captured once, on the desktop project');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/gigs');
      const trigger = page.getByRole('button', { name: /^Ver detalles/ }).first();
      test.skip((await trigger.count()) === 0, 'no gigs on the board');
      await trigger.click();
      await page.getByRole('dialog').waitFor();
      await page.screenshot({ path: `${OUT}gig-details-${width}.png`, animations: 'disabled' });
    });
  }
});

// T1814: the owner-review set for the M18 polish (light only). Written to e2e-artifacts/m18/ (git-ignored). Public
// pages only: signed-in pages (Equipo, /me, Horario) need a session and are captured by the orchestrator. Photos must
// be loaded before the shot, so the page is scrolled once (lazy images) and every <img> is awaited.
const OUT18 = fileURLToPath(new URL('../../e2e-artifacts/m18/', import.meta.url));
const WIDTHS_18 = [390, 768, 1280] as const;

/** Scrolls the page once so lazy images start, then waits until every image has finished (loaded or broken). */
async function loadAllImages(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
}

/** Images that finished with no pixels (a blank photo). Empty when the page is fine. */
const brokenImages = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.images)
      .filter((img) => img.complete && img.naturalWidth === 0 && img.getAttribute('src'))
      .map((img) => img.getAttribute('src')),
  );

test.describe('T1814 owner review: M18 polish screenshots', () => {
  test.beforeAll(() => mkdirSync(OUT18, { recursive: true }));

  for (const width of WIDTHS_18) {
    test(`home at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'captured once, on the desktop project');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await loadAllImages(page);
      expect(await brokenImages(page)).toEqual([]);
      await page.screenshot({ path: `${OUT18}home-${width}.png`, fullPage: true, animations: 'disabled' });
    });

    test(`gigs board at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'captured once, on the desktop project');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/gigs');
      await loadAllImages(page);
      expect(await brokenImages(page)).toEqual([]);
      await page.screenshot({ path: `${OUT18}gigs-${width}.png`, fullPage: true, animations: 'disabled' });
    });

    test(`gig "Ver detalles" sheet at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'captured once, on the desktop project');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/gigs');
      await page.waitForLoadState('networkidle');
      const trigger = page.getByRole('button', { name: /^Ver detalles/ }).first();
      test.skip((await trigger.count()) === 0, 'no gigs on the board');
      await trigger.click();
      const body = page.getByRole('dialog').getByTestId('profile-sheet-body');
      await expect(body).toBeVisible();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-detail-vt'));
      await loadAllImages(page);
      await page.screenshot({ path: `${OUT18}gig-sheet-${width}.png`, animations: 'disabled' });
    });

    test(`restaurant page /r/<slug> at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'captured once, on the desktop project');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/gigs');
      const href = await page.locator('a[href^="/r/"]').first().getAttribute('href');
      test.skip(!href, 'no gig restaurant on the board');
      await page.goto(href!);
      await loadAllImages(page);
      expect(await brokenImages(page)).toEqual([]);
      await page.screenshot({ path: `${OUT18}restaurant-${width}.png`, fullPage: true, animations: 'disabled' });
    });

    test(`scheduler playground, week and hours views at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'captured once, on the desktop project');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/dev/scheduler');
      const views = page.getByRole('group', { name: 'Vista' });
      await expect(views).toBeVisible();
      await views.getByRole('button', { name: 'Semana' }).click();
      await loadAllImages(page);
      await page.screenshot({ path: `${OUT18}scheduler-week-${width}.png`, fullPage: true, animations: 'disabled' });
      // "Día" is the 24-hour timeline (the hours view) of the same playground.
      await views.getByRole('button', { name: 'Día' }).click();
      await loadAllImages(page);
      await page.screenshot({ path: `${OUT18}scheduler-hours-${width}.png`, fullPage: true, animations: 'disabled' });
    });
  }
});
