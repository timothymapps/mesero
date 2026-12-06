// T1205: screenshots for owner review (not pixel diffs). PNGs go to apps/web/e2e-artifacts/m12/ (git-ignored).
// Signed-in pages (dashboard, schedule under /dashboard) need a session and are not captured here. The dev-only
// scheduler playground is captured because it is the schedule's public stand-in.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from '@playwright/test';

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
