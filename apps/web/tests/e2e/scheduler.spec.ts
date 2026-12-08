// T527: the scheduler in a real browser on /dev/scheduler (fixtures: 60 staff, ~200 shifts, PR zone).
// Covers acceptance items 1 (latency), 2 (drag/resize/create + snap), 3 (keyboard), 5 (open row), 8 (mobile
// agenda), 9 (touch long-press) and the optimistic rollback on a forced 409.
// T1815: dragging a shift onto another row (person, "Sin asignar", gig), with a mouse (stepped, in one move, and in a
// burst that does not wait for renders) and by touch, on the playground and on the owner board's "Vista por horas".
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';

const TIME = /(\d{2}):(\d{2})–(\d{2}):(\d{2})/;
const minutesOf = (h: string, m: string) => Number(h) * 60 + Number(m);

async function times(shift: Locator): Promise<{ start: number; end: number }> {
  const name = (await shift.getAttribute('aria-label')) ?? '';
  const m = TIME.exec(name);
  if (!m) throw new Error(`no time range in "${name}"`);
  return { start: minutesOf(m[1]!, m[2]!), end: minutesOf(m[3]!, m[4]!) };
}

async function open(page: Page, view: 'Día' | 'Semana') {
  await page.goto('/dev/scheduler');
  await expect(page.getByRole('grid')).toBeVisible();
  await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: view }).click();
}

/** An editable, unclipped day-view shift starting 08:00–15:00 local, so it can move ±1 h inside the window. */
async function movableShift(page: Page): Promise<Locator> {
  const rows = page.locator('[data-row]:not([data-row="__open__"])');
  const rowCount = await rows.count();
  const candidates: Locator[] = [];
  for (let r = 0; r < rowCount; r++) {
    const inRow = rows.nth(r).locator('[data-shift]:not([data-readonly="true"])');
    for (let k = 0; k < (await inRow.count()); k++) candidates.push(inRow.nth(k));
  }
  for (const c of candidates) {
    const cls = (await c.getAttribute('class')) ?? '';
    if (/msu-clip|msu-tone-(cancelled|conflict)/.test(cls)) continue;
    const { start, end } = await times(c);
    if (start >= 8 * 60 && start <= 15 * 60 && end > start) {
      const found = page.locator(`[data-shift="${await c.getAttribute('data-shift')}"]`);
      // Pointer events only reach elements inside the viewport; 61 rows are taller than the window.
      await found.scrollIntoViewIfNeeded();
      return found;
    }
  }
  throw new Error('no movable shift in fixtures');
}

/** Pixels for one snap in day view (track spans 06:00–02:00 = 1200 min). */
async function pxPerMinute(row: Locator): Promise<number> {
  const box = (await row.locator('.msu-track').boundingBox())!;
  return box.width / 1200;
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 6, from.y, { steps: 3 }); // past the 4 px activation distance
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

const center = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const liveRegion = (page: Page) => page.locator('.msu-sr-only[role="status"]');

test.describe('E32 scheduler acceptance: desktop', () => {
  test.skip(({ isMobile, hasTouch }) => isMobile || hasTouch, 'desktop only');

  test('acceptance 1: renders 60 staff × 7 days and a key move updates in < 100 ms', async ({ page }) => {
    await open(page, 'Semana');
    expect(await page.locator('[data-row]').count()).toBeGreaterThanOrEqual(61);
    expect(await page.locator('[data-shift]').count()).toBeGreaterThanOrEqual(180);
    const shift = page.locator('[data-row]:not([data-row="__open__"]) [data-shift]:not([data-readonly="true"]):not(.msu-tone-conflict)').first();
    await shift.focus();
    const ms = await shift.evaluate(
      (el) =>
        new Promise<number>((resolve) => {
          const before = el.getAttribute('aria-label');
          const t0 = performance.now();
          const obs = new MutationObserver(() => {
            const now = document.querySelector(`[data-shift="${el.getAttribute('data-shift')}"]`);
            if (now && now.getAttribute('aria-label') !== before) {
              obs.disconnect();
              resolve(performance.now() - t0);
            }
          });
          obs.observe(document.body, { subtree: true, attributes: true, childList: true, attributeFilter: ['aria-label', 'style'] });
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        }),
    );
    test.info().annotations.push({ type: 'key-move latency ms', description: ms.toFixed(1) });
    expect(ms).toBeLessThan(100);
  });

  test('acceptance 2: drag moves a shift one hour later, snapped to 15 min, same person', async ({ page }) => {
    await open(page, 'Día');
    const shift = await movableShift(page);
    const id = await shift.getAttribute('data-shift');
    const row = page.locator('[data-row]').filter({ has: shift });
    const rowId = await row.getAttribute('data-row');
    const before = await times(shift);
    const ppm = await pxPerMinute(row);
    const c = center((await shift.boundingBox())!);
    await drag(page, c, { x: c.x + 62 * ppm, y: c.y }); // 62 min → snaps to 60
    const moved = page.locator(`[data-shift="${id}"]`);
    await expect.poll(async () => (await times(moved)).start).toBe(before.start + 60);
    expect((await times(moved)).end - (await times(moved)).start).toBe(before.end - before.start);
    await expect(page.locator(`[data-row="${rowId}"] [data-shift="${id}"]`)).toHaveCount(1);
  });

  test('acceptance 2: snap 30 rounds a 40 min drag to 30 min', async ({ page }) => {
    await open(page, 'Día');
    await page.getByRole('button', { name: 'Ajuste 30 min' }).click();
    const shift = await movableShift(page);
    const id = await shift.getAttribute('data-shift');
    const before = await times(shift);
    const ppm = await pxPerMinute(page.locator('[data-row]').filter({ has: shift }));
    const c = center((await shift.boundingBox())!);
    await drag(page, c, { x: c.x + 40 * ppm, y: c.y });
    await expect.poll(async () => (await times(page.locator(`[data-shift="${id}"]`))).start).toBe(before.start + 30);
  });

  test('acceptance 5: drag an open shift onto a person (assign), then back to "Turnos abiertos" (unassign)', async ({ page }) => {
    await open(page, 'Día');
    await page.evaluate(() => window.scrollTo(0, 0));
    const openShift = page.locator('[data-row="__open__"] [data-shift]:not([data-readonly="true"])').first();
    const id = await openShift.getAttribute('data-shift');
    const person = page.locator('[data-row]:not([data-row="__open__"])').first();
    const personId = await person.getAttribute('data-row');
    await expect(person).toBeInViewport();
    const c = center((await openShift.boundingBox())!);
    const p = (await person.locator('.msu-track').boundingBox())!;
    await drag(page, c, { x: c.x, y: p.y + p.height / 2 });
    await expect(page.locator(`[data-row="${personId}"] [data-shift="${id}"]`)).toHaveCount(1);

    const assigned = page.locator(`[data-shift="${id}"]`);
    const c2 = center((await assigned.boundingBox())!);
    const o = (await page.locator('[data-row="__open__"] .msu-track').boundingBox())!;
    await drag(page, c2, { x: c2.x, y: o.y + o.height / 2 });
    await expect(page.locator(`[data-row="__open__"] [data-shift="${id}"]`)).toHaveCount(1);
  });

  test('acceptance 2: resize the end edge by +30 min and the start edge by −30 min', async ({ page }) => {
    await open(page, 'Día');
    const shift = await movableShift(page);
    const id = await shift.getAttribute('data-shift');
    const before = await times(shift);
    const ppm = await pxPerMinute(page.locator('[data-row]').filter({ has: shift }));
    let b = (await shift.boundingBox())!;
    await drag(page, { x: b.x + b.width - 1, y: b.y + b.height / 2 }, { x: b.x + b.width - 1 + 30 * ppm, y: b.y + b.height / 2 });
    const s = page.locator(`[data-shift="${id}"]`);
    await expect.poll(async () => (await times(s)).end).toBe(before.end + 30);
    expect((await times(s)).start).toBe(before.start);

    b = (await s.boundingBox())!;
    await drag(page, { x: b.x + 1, y: b.y + b.height / 2 }, { x: b.x + 1 - 30 * ppm, y: b.y + b.height / 2 });
    await expect.poll(async () => (await times(s)).start).toBe(before.start - 30);
  });

  test('acceptance 2: drag on an empty row creates a snapped shift', async ({ page }) => {
    await open(page, 'Día');
    const row = page.locator('[data-row]:not([data-row="__open__"])').filter({ hasNot: page.locator('[data-shift]') }).first();
    const rowId = await row.getAttribute('data-row');
    await row.scrollIntoViewIfNeeded();
    const t = (await row.locator('.msu-track').boundingBox())!;
    const ppm = t.width / 1200;
    // 10:07 → 14:08 local (window starts 06:00) → snapped 10:00–14:15 (15-min snap, nearest).
    const y = t.y + t.height / 2;
    await drag(page, { x: t.x + (4 * 60 + 7) * ppm, y }, { x: t.x + (8 * 60 + 8) * ppm, y });
    const created = page.locator(`[data-row="${rowId}"] [data-shift]`);
    await expect(created).toHaveCount(1);
    const got = await times(created);
    expect(got.start % 15).toBe(0);
    expect(got.end % 15).toBe(0);
    expect(Math.abs(got.start - 10 * 60)).toBeLessThanOrEqual(15);
    expect(Math.abs(got.end - 14 * 60)).toBeLessThanOrEqual(15);
  });

  test('acceptance 3: keyboard move, resize, row change and live region', async ({ page }) => {
    await open(page, 'Día');
    const shift = await movableShift(page);
    const id = await shift.getAttribute('data-shift');
    const before = await times(shift);
    await shift.focus();
    await page.keyboard.press('ArrowRight');
    const s = page.locator(`[data-shift="${id}"]`);
    await expect.poll(async () => (await times(s)).start).toBe(before.start + 15);
    await expect(liveRegion(page)).toContainText('Turno movido');
    await expect(s).toBeFocused();

    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(async () => (await times(s)).end).toBe(before.end + 30);

    const rowBefore = await page.locator('[data-row]').filter({ has: s }).getAttribute('data-row');
    await page.keyboard.press('ArrowUp');
    await expect.poll(async () => page.locator('[data-row]').filter({ has: page.locator(`[data-shift="${id}"]`) }).getAttribute('data-row')).not.toBe(rowBefore);

    expect(await page.locator('[data-shift][tabindex="0"]').count()).toBe(1);
  });

  test('rollback: a forced 409 returns the shift to its place and announces the failure', async ({ page }) => {
    await open(page, 'Día');
    await page.getByLabel('Forzar 409 (los cambios se rechazan)').check();
    const shift = await movableShift(page);
    const id = await shift.getAttribute('data-shift');
    const before = await times(shift);
    const ppm = await pxPerMinute(page.locator('[data-row]').filter({ has: shift }));
    const c = center((await shift.boundingBox())!);
    await drag(page, c, { x: c.x + 60 * ppm, y: c.y });
    await expect(liveRegion(page)).toContainText('No se pudo guardar el cambio');
    await expect.poll(async () => times(page.locator(`[data-shift="${id}"]`))).toEqual(before);

    await page.locator(`[data-shift="${id}"]`).focus();
    await page.keyboard.press('ArrowRight');
    await expect(liveRegion(page)).toContainText('No se pudo guardar el cambio');
    await expect.poll(async () => times(page.locator(`[data-shift="${id}"]`))).toEqual(before);
  });
});

test.describe('E32 scheduler acceptance: tablet touch', () => {
  test.skip(({ hasTouch, isMobile }) => !hasTouch || isMobile, 'touch tablet only');

  test('acceptance 9: long-press then drag moves a shift; a quick swipe does not', async ({ page }) => {
    await open(page, 'Día');
    const shift = await movableShift(page);
    const id = await shift.getAttribute('data-shift');
    const before = await times(shift);
    const ppm = await pxPerMinute(page.locator('[data-row]').filter({ has: shift }));
    const c = center((await shift.boundingBox())!);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });

    // Quick swipe (no hold): must not start a drag.
    await touch('touchStart', c.x, c.y);
    for (let i = 1; i <= 6; i++) await touch('touchMove', c.x + i * 10 * ppm, c.y);
    await touch('touchEnd', 0, 0);
    await page.waitForTimeout(200);
    expect(await times(page.locator(`[data-shift="${id}"]`))).toEqual(before);

    // Long press (> 250 ms), then move 60 min.
    await touch('touchStart', c.x, c.y);
    await page.waitForTimeout(400);
    for (let i = 1; i <= 10; i++) await touch('touchMove', c.x + (i * 60 * ppm) / 10, c.y);
    await touch('touchEnd', 0, 0);
    await expect.poll(async () => (await times(page.locator(`[data-shift="${id}"]`))).start).toBe(before.start + 60);
  });
});

test.describe('E32 scheduler acceptance: mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('acceptance 8: below 768 px the agenda replaces the grid; tap selects', async ({ page }) => {
    await page.goto('/dev/scheduler');
    const agenda = page.getByRole('region', { name: 'Horario de turnos' });
    await expect(agenda).toBeVisible();
    await expect(page.getByRole('grid')).toHaveCount(0);
    await expect(page.locator('.msu-handle')).toHaveCount(0);
    const first = agenda.getByRole('button').first();
    await first.tap();
    await expect(page.getByText(/^Seleccionado: /)).toBeVisible();
  });
});

// ---- T1815: drag onto another row ----

type Point = { x: number; y: number };
type Gesture = 'mouse' | 'mouse-one-move' | 'mouse-burst' | 'touch';

/** Brings a shift to the middle of the grid's sideways scroll box and the window; returns a point on it to press. */
async function pressPoint(shift: Locator): Promise<Point> {
  await shift.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  return center((await shift.boundingBox())!);
}

/** Middle of a row's track at the given x (a drop there changes the row only, not the time). */
async function rowPoint(page: Page, rowId: string, x: number): Promise<Point> {
  const track = page.locator(`[data-row="${rowId}"] .msu-track`);
  await expect(track).toBeInViewport();
  const b = (await track.boundingBox())!;
  return { x, y: b.y + b.height / 2 };
}

async function touchDrag(cdp: CDPSession, page: Page, from: Point, to: Point) {
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p: Point) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [p] });
  await touch('touchStart', from);
  await page.waitForTimeout(400); // past the 250 ms long-press
  for (let i = 1; i <= 10; i++) await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 });
  await touch('touchEnd', to);
}

/**
 * Drags from `from` to `to` with one of the gestures. 'mouse-one-move' is what a browser agent sends (press, a single
 * move to the target, release). 'mouse-burst' sends the moves and the release without waiting for the page in
 * between, like a quick hand on a busy page: the release can come before React has rendered the drag.
 */
async function dragWith(page: Page, gesture: Gesture, from: Point, to: Point) {
  if (gesture === 'mouse') return drag(page, from, to);
  if (gesture === 'mouse-one-move') {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  if (gesture === 'touch') return touchDrag(cdp, page, from, to);
  const mouse = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', p: Point) =>
    cdp.send('Input.dispatchMouseEvent', { type, ...p, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  await mouse('mouseMoved', from);
  await mouse('mousePressed', from);
  const burst: Promise<unknown>[] = [];
  for (let i = 1; i <= 8; i++) burst.push(mouse('mouseMoved', { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 }));
  burst.push(mouse('mouseReleased', to));
  await Promise.all(burst);
}

/** The owner board (fixtures, real ScheduleBoard) in "Vista por horas". */
async function openBoardHours(page: Page) {
  await page.goto('/dev/scheduler/board');
  await page.evaluate(() => window.localStorage.removeItem('mesero.schedule.view'));
  await page.reload();
  await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: 'Vista por horas' }).click();
  await expect(page.getByRole('grid', { name: 'Horario de turnos' })).toBeVisible();
}

/**
 * The board's move request (Server Action `moveShift`) for shift `id`, as sent. The dev board has no services, so the
 * action itself fails afterwards; what matters here is that the drop sends the move with the right person.
 */
function moveRequest(page: Page, id: string) {
  return page
    .waitForRequest((r) => r.method() === 'POST' && (r.postData() ?? '').includes(`"id":"${id}"`), { timeout: 10_000 })
    .then((r) => (JSON.parse(r.postData()!) as Array<{ id: string; resourceId: string | null; start: string; end: string }>)[0]!);
}

// Crowded fixture rows (apps/web/src/app/dev/scheduler/crowded.ts): open row, staff stf-01..08, gig worker gig-01.
const OPEN = '__open__';

for (const gesture of ['mouse', 'mouse-one-move', 'mouse-burst', 'touch'] as const) {
  test.describe(`T1815 drag onto another row, owner board "Vista por horas" (${gesture})`, () => {
    test.skip(({ isMobile, hasTouch }) => isMobile || (gesture === 'touch' ? !hasTouch : hasTouch), 'gesture runs on its own project');

    test('person → person sends the reassign; person → "Sin asignar" unassigns; open → person assigns', async ({ page }) => {
      await openBoardHours(page);
      const cases: Array<[from: string, to: string]> = [
        ['stf-04', 'stf-05'],
        ['stf-04', OPEN],
        [OPEN, 'stf-05'],
      ];
      for (const [fromRow, toRow] of cases) {
        const shift = page.locator(`[data-row="${fromRow}"] [data-shift]:not([data-readonly="true"])`).first();
        const id = (await shift.getAttribute('data-shift'))!;
        const before = await times(shift);
        const from = await pressPoint(shift);
        const to = await rowPoint(page, toRow, from.x);
        const sent = moveRequest(page, id);
        await dragWith(page, gesture, from, to);
        const body = await sent;
        expect(body.resourceId).toBe(toRow === OPEN ? null : toRow);
        // Straight down: the time stays (within one snap, the press point is not exactly on a snap line).
        const start = new Date(body.start);
        const startMin = ((start.getUTCHours() - 4 + 24) % 24) * 60 + start.getUTCMinutes();
        expect(Math.abs(startMin - before.start)).toBeLessThanOrEqual(15);
        // The dev board cannot save (no services): the card goes back and the page is ready for the next drag.
        await expect(page.locator(`[data-row="${fromRow}"] [data-shift="${id}"]`)).toHaveCount(1);
        await expect(page.locator(`[data-shift="${id}"]`)).not.toHaveAttribute('aria-busy', 'true');
      }
    });

    test('anything → a gig row shows the gig message and sends nothing', async ({ page }) => {
      await openBoardHours(page);
      for (const fromRow of ['stf-04', OPEN]) {
        const shift = page.locator(`[data-row="${fromRow}"] [data-shift]:not([data-readonly="true"])`).first();
        const id = (await shift.getAttribute('data-shift'))!;
        let posted = false;
        const onRequest = (r: { method(): string; postData(): string | null }) => {
          if (r.method() === 'POST' && (r.postData() ?? '').includes(`"id":"${id}"`)) posted = true;
        };
        page.on('request', onRequest);
        const from = await pressPoint(shift);
        await dragWith(page, gesture, from, await rowPoint(page, 'gig-01', from.x));
        // (Next's route announcer is an empty alert too, so the board's alert is picked by its text.)
        await expect(page.getByRole('alert').filter({ hasText: 'Las personas de gigs solo trabajan el turno que aceptaron' })).toBeVisible();
        await expect(page.locator(`[data-row="${fromRow}"] [data-shift="${id}"]`)).toHaveCount(1);
        page.off('request', onRequest);
        expect(posted).toBe(false);
      }
    });
  });

  test.describe(`T1815 drag onto another row, playground "Día" (${gesture})`, () => {
    test.skip(({ isMobile, hasTouch }) => isMobile || (gesture === 'touch' ? !hasTouch : hasTouch), 'gesture runs on its own project');

    test('person → person and back to "Turnos abiertos": the shift changes row', async ({ page }) => {
      await open(page, 'Día');
      await page.evaluate(() => window.scrollTo(0, 0));
      const people = page.locator('[data-row]:not([data-row="__open__"])');
      const [a, b] = [(await people.nth(0).getAttribute('data-row'))!, (await people.nth(1).getAttribute('data-row'))!];
      const shift = page.locator(`[data-row="${a}"] [data-shift]:not([data-readonly="true"])`).first();
      const id = (await shift.getAttribute('data-shift'))!;
      let from = await pressPoint(shift);
      await dragWith(page, gesture, from, await rowPoint(page, b, from.x));
      await expect(page.locator(`[data-row="${b}"] [data-shift="${id}"]`)).toHaveCount(1);

      const moved = page.locator(`[data-shift="${id}"]`);
      from = await pressPoint(moved);
      await dragWith(page, gesture, from, await rowPoint(page, OPEN, from.x));
      await expect(page.locator(`[data-row="${OPEN}"] [data-shift="${id}"]`)).toHaveCount(1);
    });
  });
}
