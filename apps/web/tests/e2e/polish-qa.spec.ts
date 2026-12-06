// T1814: QA for the M18 polish. Three passes, all read-only (no sign-in, no Aplicar, no form submits):
//   1. reduced motion: on home, /gigs and the "Ver detalles" sheet nothing animates after load, and content is visible;
//   2. keyboard only: Tab to "Ver detalles", Enter opens the sheet, Tab walks the body and the controls, ←/→ move
//      the photo, Esc closes and returns focus to the trigger;
//   3. layout shift: CLS on /gigs from navigation until settled, and on the dev board after a week change.
// Numbers are written to testInfo.annotations and console.log so they show up in the run output.
import { expect, test, type Page, type TestInfo } from '@playwright/test';

type Shift = { value: number; startTime: number; hadRecentInput: boolean };
declare global {
  interface Window {
    __shifts?: Shift[];
    __mark?: number;
  }
}

/** Records every layout-shift entry from document start (before any page script runs). */
const RECORD_SHIFTS = () => {
  window.__shifts = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as unknown as Shift[]) {
      window.__shifts!.push({ value: e.value, startTime: e.startTime, hadRecentInput: e.hadRecentInput });
    }
  }).observe({ type: 'layout-shift', buffered: true });
};

/** CLS as the web-vitals definition: session windows (gap < 1 s, max 5 s), input-driven shifts excluded. */
function clsOf(shifts: Shift[]): number {
  const usable = shifts.filter((s) => !s.hadRecentInput).sort((a, b) => a.startTime - b.startTime);
  let best = 0;
  let windowSum = 0;
  let windowStart = -Infinity;
  let last = -Infinity;
  for (const s of usable) {
    if (s.startTime - last > 1000 || s.startTime - windowStart > 5000) {
      windowSum = 0;
      windowStart = s.startTime;
    }
    windowSum += s.value;
    last = s.startTime;
    best = Math.max(best, windowSum);
  }
  return best;
}

async function readShifts(page: Page, since = 0): Promise<Shift[]> {
  return page.evaluate((from) => (window.__shifts ?? []).filter((s) => s.startTime >= from), since);
}

/** Running animations and transitions, minus infinite ones (a spinner is allowed to keep going). */
const runningMotion = () =>
  document
    .getAnimations()
    .filter((a) => a.playState === 'running' && (a.effect?.getTiming().iterations ?? 1) !== Infinity)
    .map((a) => {
      const css = a as CSSAnimation & CSSTransition;
      const kind = css.animationName ? `animation:${css.animationName}` : css.transitionProperty ? `transition:${css.transitionProperty}` : a.constructor.name;
      const target = (a.effect as KeyframeEffect | null)?.target as Element | null | undefined;
      return `${kind} on ${target?.tagName ?? '?'}.${String(target?.className ?? '').slice(0, 60)}`;
    });

async function expectStaticPage(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate(runningMotion), { timeout: 5_000, message: 'running animations after load' }).toEqual([]);
}

type FocusMatch = { name?: RegExp; roledescription?: string; inDialog?: boolean };

/** Presses Tab until the focused element matches (bounded). The match runs in the page on plain data. */
async function tabUntil(page: Page, match: FocusMatch, limit = 300): Promise<void> {
  const spec = { name: match.name?.source ?? null, roledescription: match.roledescription ?? null, inDialog: match.inDialog ?? false };
  for (let i = 0; i < limit; i++) {
    const hit = await page.evaluate((m) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      if (m.inDialog && !el.closest('[role="dialog"]')) return false;
      if (m.roledescription && el.getAttribute('aria-roledescription') !== m.roledescription) return false;
      if (m.name) {
        const label = el.getAttribute('aria-label') ?? el.textContent ?? '';
        if (!new RegExp(m.name).test(label)) return false;
      }
      return true;
    }, spec);
    if (hit) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`focus never reached ${JSON.stringify(spec)}`);
}

/** The accessible-ish label of the focused element, for the Tab order record. */
const focusedLabel = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return '';
    return el.getAttribute('aria-label') ?? el.getAttribute('aria-describedby') ?? el.textContent?.trim().slice(0, 40) ?? el.tagName;
  });

test.describe('T1814 reduced motion: nothing animates, content is visible', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('home: no running CSS animation or transition after load, hero visible', async ({ page }) => {
    await page.goto('/');
    await expectStaticPage(page);
    await expect(page.locator('main h1').first()).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('main')!).opacity)).toBe('1');
  });

  test('/gigs: no running animation after load, board visible', async ({ page }) => {
    await page.goto('/gigs');
    await expectStaticPage(page);
    await expect(page.locator('main h1').first()).toBeVisible();
    const cards = await gigTriggers(page);
    if ((await cards.count()) > 0) await expect(cards.first()).toBeVisible();
  });

  test('/gigs "Ver detalles" sheet: no running animation once open, sheet visible', async ({ page }) => {
    await page.goto('/gigs');
    const triggers = await gigTriggers(page);
    test.skip((await triggers.count()) === 0, 'no gigs on the board');
    await triggers.first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('profile-sheet-body')).toBeVisible();
    await expectStaticPage(page);
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-detail-vt'))).toBe(false);
  });
});

/** The "Ver detalles" triggers once the board has rendered (count() does not wait, so wait for the network first). */
async function gigTriggers(page: Page) {
  await page.waitForLoadState('networkidle');
  return page.getByRole('button', { name: /^Ver detalles/ });
}

test.describe('T1814 keyboard only: "Ver detalles" sheet', () => {
  test('Tab to the trigger, Enter opens, Tab reaches the body and controls, arrows change the photo, Esc returns focus', async ({ page }, testInfo) => {
    await page.goto('/gigs');
    const triggers = await gigTriggers(page);
    test.skip((await triggers.count()) === 0, 'no gigs on the board');
    const trigger = triggers.first();
    await tabUntil(page, { name: /^Ver detalles/ });
    await expect(trigger).toBeFocused();

    // Enter opens the sheet (keyboard activation of the trigger button).
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/[?&]detalle=/);

    // Walk Tab inside the dialog until "Siguiente" or until focus wraps to its first stop. Never press Enter or Space
    // here: Aplicar is a link to sign-in when signed out, and it must not be followed.
    const order: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const label = await focusedLabel(page);
      order.push(label);
      const inDialog = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
      expect(inDialog, `focus left the sheet at step ${i} (${label})`).toBe(true);
      if (label === 'Siguiente' || (i > 0 && label === order[0])) break;
    }
    const seen = new Set(order);
    const trail = order.join(' > ');
    expect(seen.has('Detalles'), `body region "Detalles" in Tab order: ${trail}`).toBe(true);
    expect(seen.has('Aplicar') || [...seen].some((s) => s.startsWith('Aplicar')), `Aplicar in Tab order: ${trail}`).toBe(true);

    // Anterior and Siguiente only exist for a list of two or more gigs; the local board may hold one.
    const hasNav = (await triggers.count()) >= 2;
    if (hasNav) {
      expect(seen.has('Anterior') && seen.has('Siguiente'), `Anterior and Siguiente in Tab order: ${trail}`).toBe(true);
    } else {
      testInfo.annotations.push({ type: 'not exercised', description: 'Anterior/Siguiente: one gig on the board' });
    }

    // ←/→ on the carousel move the photo. The carousel is a Tab stop only with two or more photos.
    const hasCarousel = (await dialog.getByRole('button', { name: 'Foto siguiente' }).count()) > 0;
    if (hasCarousel) {
      expect(seen.has('Foto siguiente'), `carousel arrow in Tab order: ${trail}`).toBe(true);
      await tabUntil(page, { roledescription: 'carrusel', inDialog: true });
      const status = dialog.locator('[aria-live="polite"]');
      const before = (await status.textContent()) ?? '';
      await page.keyboard.press('ArrowRight');
      await expect(status).not.toHaveText(before);
      await page.keyboard.press('ArrowLeft');
      await expect(status).toHaveText(before);
    } else {
      testInfo.annotations.push({ type: 'not exercised', description: 'arrow keys: the gig on the board has fewer than two photos' });
    }

    // Esc closes the sheet and returns focus to the trigger.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page).not.toHaveURL(/[?&]detalle=/);
  });
});

test.describe('T1814 layout shift (CLS)', () => {
  test('/gigs: CLS from navigation until settled is below 0.1', async ({ page }, testInfo: TestInfo) => {
    await page.addInitScript(RECORD_SHIFTS);
    await page.goto('/gigs', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000); // settled: no shift for 2 s after the network is idle
    const shifts = await readShifts(page);
    const cls = clsOf(shifts);
    const raw = shifts.filter((s) => !s.hadRecentInput).reduce((n, s) => n + s.value, 0);
    const note = `CLS /gigs (navigation until settled): ${cls.toFixed(4)} (sum of ${shifts.length} shift entries, ${raw.toFixed(4)} unwindowed)`;
    testInfo.annotations.push({ type: 'CLS /gigs', description: `${cls.toFixed(4)} (${testInfo.project.name})` });
    expect(cls, note).toBeLessThan(0.1);
  });

  test('/dev/scheduler/board: CLS after a week change is below 0.1', async ({ page }, testInfo: TestInfo) => {
    await page.addInitScript(RECORD_SHIFTS);
    await page.goto('/dev/scheduler/board', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
    const initial = clsOf(await readShifts(page));

    // Week change through the toolbar (a client navigation to ?week=). Next week, or previous when the horizon blocks it.
    const next = page.getByRole('link', { name: 'Semana siguiente' });
    const prev = page.getByRole('link', { name: 'Semana anterior' });
    const link = (await next.count()) > 0 ? next : prev;
    test.skip((await link.count()) === 0, 'no week navigation on the board');
    const mark = await page.evaluate(() => {
      window.__mark = performance.now();
      return window.__mark;
    });
    await link.click();
    await expect(page).toHaveURL(/[?&]week=/);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    const weekShifts = await readShifts(page, mark);
    const cls = clsOf(weekShifts);
    const note = `CLS /dev/scheduler/board after week change: ${cls.toFixed(4)} (initial load ${initial.toFixed(4)}, ${weekShifts.length} entries after the click)`;
    testInfo.annotations.push({ type: 'CLS week change', description: `${cls.toFixed(4)} (${testInfo.project.name})` });
    expect(cls, note).toBeLessThan(0.1);
  });
});
