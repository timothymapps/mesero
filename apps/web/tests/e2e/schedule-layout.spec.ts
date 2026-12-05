// T1307: the owner schedule's layout with a crowded week ("nothing mushed together"). Runs on the dev-only
// /dev/scheduler/board page: the real ScheduleBoard inside the real app shell (sidebar open from 1024 px), fed
// fixtures, no services. Asserts geometry, not pixels: nothing overlaps, nothing is cut, the grid scrolls inside its
// own box (never the page) and the name column stays visible. Screenshots for review go to e2e-artifacts/m13/
// (git-ignored).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

const OUT = fileURLToPath(new URL('../../e2e-artifacts/m13/', import.meta.url));
const WIDTHS = [1024, 1280, 1568] as const;
const PATH = '/dev/scheduler/board';

type Box = { x: number; y: number; width: number; height: number };

/** True when two boxes share more than a hairline (sub-pixel rounding is not an overlap). */
const intersects = (a: Box, b: Box) =>
  a.x + a.width - b.x > 1 && b.x + b.width - a.x > 1 && a.y + a.height - b.y > 1 && b.y + b.height - a.y > 1;
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 1 &&
  inner.y >= outer.y - 1 &&
  inner.x + inner.width <= outer.x + outer.width + 1 &&
  inner.y + inner.height <= outer.y + outer.height + 1;

/** Bounding boxes of every match, read in one round trip (page coordinates of the current scroll). */
async function boxes(locator: Locator): Promise<Box[]> {
  return locator.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
}

function expectNoOverlap(list: Box[], what: string) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      expect(intersects(list[i]!, list[j]!), `${what} ${i} and ${j} overlap: ${JSON.stringify([list[i], list[j]])}`).toBe(false);
    }
  }
}

async function expectNoPageScrollX(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, 'the page itself must not scroll sideways').toBeLessThanOrEqual(client);
}

async function openBoard(page: Page, width: number, view: 'Semana' | 'Vista por horas') {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(PATH);
  await page.evaluate(() => window.localStorage.removeItem('mesero.schedule.view'));
  await page.reload();
  await expect(page.getByRole('group', { name: 'Vista' })).toBeVisible();
  await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: view }).click();
}

/** The name column stays where it is when the grid scrolls fully to the right, and is what is painted there. */
async function expectStickyNames(scroller: Locator, nameCell: Locator) {
  await scroller.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  const box = (await scroller.boundingBox())!;
  const cell = (await nameCell.boundingBox())!;
  expect(Math.abs(cell.x - box.x), 'name column sticks to the left edge').toBeLessThanOrEqual(2);
  const onTop = await nameCell.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit !== null && el.contains(hit);
  });
  expect(onTop, 'name column is painted above the scrolled cells').toBe(true);
  await scroller.evaluate((el) => {
    el.scrollLeft = 0;
  });
}

test.describe('T1307 schedule layout: nothing mushed together', () => {
  test.skip(({ isMobile, hasTouch }) => isMobile || hasTouch, 'desktop widths; the phone layout has its own test');
  test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

  for (const width of WIDTHS) {
    test(`week view at ${width}px: day columns, chips, names and toolbar do not overlap`, async ({ page }) => {
      await openBoard(page, width, 'Semana');
      const grid = page.getByRole('grid', { name: 'Horario semanal por empleado' });
      const scroller = page.locator('.msu-week-scroll');

      await expectNoPageScrollX(page);
      // The grid uses the content width (the shell's reading-width cap is lifted on this page).
      const main = (await page.locator('main').boundingBox())!;
      const scrollBox = (await scroller.boundingBox())!;
      expect(scrollBox.width).toBeGreaterThan(main.width - 2 * 24 - 2);

      // Day headers: a minimum width each, side by side, the total inside its header.
      const days = await boxes(grid.locator('thead th.msu-week-day'));
      expect(days).toHaveLength(7);
      for (const d of days) expect(d.width).toBeGreaterThanOrEqual(150);
      expectNoOverlap(days, 'day headers');
      const dayHeaders = grid.locator('thead th.msu-week-day');
      for (let i = 0; i < 7; i++) {
        const th = (await dayHeaders.nth(i).boundingBox())!;
        for (const part of await boxes(dayHeaders.nth(i).locator('.msu-week-dayname, .msu-week-date, .msu-week-total'))) {
          expect(inside(part, th), `day header ${i} part spills out`).toBe(true);
        }
      }

      // Chips: nothing is cut inside a card; cards and the add target of a cell are stacked, not on top of each other.
      const cut = await grid.locator('.msu-wcard').evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1 || [...el.children].some((c) => c.scrollWidth > c.clientWidth + 1))
          .map((el) => el.getAttribute('aria-label')),
      );
      expect(cut, 'cards with clipped content').toEqual([]);
      const widest = grid.locator('.msu-wcard-time', { hasText: '12:45–10' }).first();
      const lineHeight = await widest.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
      expect((await widest.boundingBox())!.height, '"12:45–10 p. m." stays on one line').toBeLessThan(lineHeight * 1.5);
      const cells = grid.locator('td.msu-week-cell');
      const cellCount = await cells.count();
      for (let i = 0; i < cellCount; i++) {
        const cell = cells.nth(i);
        const parts = await boxes(cell.locator('.msu-wcard, .msu-week-add'));
        expectNoOverlap(parts, `cell ${i} chips`);
        const cellBox = (await cell.boundingBox())!;
        for (const p of parts) expect(inside(p, cellBox), `cell ${i} chip spills out`).toBe(true);
      }

      // Names: name, role and weekly hours each keep their own space in the name column.
      const people = grid.locator('th.msu-week-person');
      const peopleCount = await people.count();
      for (let i = 0; i < peopleCount; i++) {
        const th = (await people.nth(i).boundingBox())!;
        const parts = await boxes(people.nth(i).locator('.msu-week-name, .msu-week-role, .msu-week-total'));
        expectNoOverlap(parts, `row header ${i} parts`);
        for (const p of parts) expect(inside(p, th), `row header ${i} part spills out`).toBe(true);
      }
      await expectStickyNames(scroller, people.first());

      // Toolbar: three groups, each on one line, never on top of each other.
      const groups = page.locator('[data-toolbar-group]');
      expect(await groups.count()).toBe(3);
      expectNoOverlap(await boxes(groups), 'toolbar groups');
      for (let i = 0; i < 3; i++) {
        const tops = (await boxes(groups.nth(i).locator(':scope > *:not(label)'))).map((b) => Math.round(b.y + b.height / 2));
        expect(Math.max(...tops) - Math.min(...tops), `toolbar group ${i} wrapped inside`).toBeLessThanOrEqual(2);
      }

      await page.screenshot({ path: `${OUT}schedule-week-${width}.png`, fullPage: true, animations: 'disabled' });
    });

    test(`hours view at ${width}px: hour columns, day headers and blocks do not overlap`, async ({ page }) => {
      await openBoard(page, width, 'Vista por horas');
      const grid = page.locator('.msu-grid');
      const scroller = page.locator('.msu-grid-scroll');
      await expect(grid).toBeVisible();
      await expectNoPageScrollX(page);

      // Each day column gives every clock hour (06:00–02:00, 20 h) at least 24 px, so the grid scrolls in its box.
      const days = await boxes(grid.locator('.msu-header .msu-day'));
      expect(days).toHaveLength(7);
      for (const d of days) expect(d.width).toBeGreaterThanOrEqual(20 * 24 - 1);
      expectNoOverlap(days, 'day columns');
      const scrollable = await scroller.evaluate((el) => el.scrollWidth > el.clientWidth);
      expect(scrollable, 'the hours grid scrolls inside its own box').toBe(true);

      // Day header: "vie 04" and "7 h 30 min" never run together; ruler labels never touch.
      const headers = grid.locator('.msu-header .msu-day');
      for (let i = 0; i < 7; i++) {
        const parts = await boxes(headers.nth(i).locator(':scope > span'));
        expect(parts.length).toBe(2);
        expectNoOverlap(parts, `day header ${i}`);
        const gap = parts[1]!.y >= parts[0]!.y + parts[0]!.height - 1 || parts[1]!.x - (parts[0]!.x + parts[0]!.width) >= 4;
        expect(gap, `day header ${i}: day and total need space between them`).toBe(true);
        expectNoOverlap(await boxes(headers.nth(i).locator('.msu-tick')), `day ${i} ruler labels`);
      }

      // Blocks: same-row blocks never overlap, and a block of 4 h or more shows its whole time.
      const rows = grid.locator('[role="row"][data-row]');
      const rowCount = await rows.count();
      for (let r = 0; r < rowCount; r++) expectNoOverlap(await boxes(rows.nth(r).locator('.msu-shift')), `row ${r} blocks`);
      const clipped = await grid.locator('.msu-shift').evaluateAll((els) =>
        els
          .filter((el) => el.getBoundingClientRect().width >= 4 * 24)
          .filter((el) => {
            const time = el.querySelector('.msu-time');
            if (!time) return true;
            return time.getBoundingClientRect().right > el.getBoundingClientRect().right + 1;
          })
          .map((el) => el.getAttribute('aria-label')),
      );
      expect(clipped, 'blocks of 4 h or more whose time is cut').toEqual([]);

      await expectStickyNames(scroller, grid.locator('[role="row"][data-row] [role="rowheader"]').first());
      await page.screenshot({ path: `${OUT}schedule-hours-${width}.png`, fullPage: true, animations: 'disabled' });
    });
  }
});

test.describe('T1307 schedule layout on a phone (day list)', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone only');

  test('the day list fits the screen and its items do not overlap', async ({ page }) => {
    await page.goto(PATH);
    await expect(page.locator('.msu-agenda')).toBeVisible();
    await expectNoPageScrollX(page);
    const days = page.locator('.msu-agenda-day');
    const dayCount = await days.count();
    expect(dayCount).toBe(7);
    for (let i = 0; i < dayCount; i++) expectNoOverlap(await boxes(days.nth(i).locator('.msu-agenda-item')), `day ${i} items`);
    const groups = page.locator('[data-toolbar-group]');
    expectNoOverlap(await boxes(groups), 'toolbar groups');
    mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: `${OUT}schedule-phone.png`, fullPage: true, animations: 'disabled' });
  });
});
