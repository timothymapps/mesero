// Browser tests for the scheduler (T527). Runs against the dev-only /dev/scheduler playground (fixtures, no
// database calls). Uses the locally installed Chrome (channel 'chrome') so no browser download is needed;
// set PLAYWRIGHT_CHANNEL=chromium to use Playwright's own build (e.g. in CI after `playwright install chromium`).
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3107);
const channel = process.env.PLAYWRIGHT_CHANNEL === 'chromium' ? undefined : 'chrome';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? 'line' : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1400, height: 900 } } },
    { name: 'tablet-touch', use: { channel, viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: false } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel } },
  ],
  webServer: {
    command: `pnpm exec next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/dev/scheduler`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
