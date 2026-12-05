// T1205: axe-core (already a dependency of @mesero/scheduler-ui, injected from its node_modules; no extra package)
// on the public pages that need no sign-in. Fails on serious and critical WCAG 2.x A/AA violations.
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';

const requireFromUi = createRequire(new URL('../../../../packages/scheduler-ui/package.json', import.meta.url));
const AXE_SOURCE = requireFromUi.resolve('axe-core/axe.min.js');

const PAGES = ['/', '/login', '/gigs', '/about', '/terminos', '/privacidad'] as const;
const WIDTHS = [360, 1280] as const;

type Violation = { id: string; impact?: string | null; help: string; nodes: { target: unknown }[] };

test.describe('axe on public pages (T1205)', () => {
  for (const path of PAGES) {
    for (const width of WIDTHS) {
      test(`axe: ${path} at ${width}px has no serious or critical violations`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await page.addScriptTag({ path: AXE_SOURCE });
        const violations = await page.evaluate(async () => {
          const result = await (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Violation[] }> } })
            .axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
          return result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => String(n.target)) }));
        });
        const blocking = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
      });
    }
  }
});

// T1702: the "Ver detalles" sheet on the gig board. Skipped when the board has no gigs in this environment.
test.describe('axe on the "Ver detalles" sheet (T1702)', () => {
  for (const width of WIDTHS) {
    test(`axe: /gigs "Ver detalles" sheet at ${width}px has no serious or critical violations; Esc returns focus`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/gigs');
      const trigger = page.getByRole('button', { name: /^Ver detalles/ }).first();
      test.skip((await trigger.count()) === 0, 'no gigs on the board');
      await trigger.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(/[?&]detalle=/);
      await page.addScriptTag({ path: AXE_SOURCE });
      const violations = await page.evaluate(async () => {
        const result = await (window as unknown as { axe: { run: (ctx: Element, opts: object) => Promise<{ violations: Violation[] }> } })
          .axe.run(document.querySelector('[role="dialog"]') as Element, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        return result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => String(n.target)) }));
      });
      const blocking = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(page).not.toHaveURL(/[?&]detalle=/);
    });
  }
});
