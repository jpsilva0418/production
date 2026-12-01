import { defineConfig } from '@playwright/test';

// Browser tests. By default they start the portal locally (simulated D1 + R2, sample
// data, email capture). Set PORTAL_BASE_URL + PREVIEW_KEY to run the read-only smoke
// suite against a deployed preview instead.
const remote = process.env.PORTAL_BASE_URL;
const port = 8799;

export default defineConfig({
  testDir: './e2e',
  testMatch: remote ? /smoke\.spec\.ts/ : /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1, // one shared sample database
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: remote || `http://127.0.0.1:${port}`,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 900 } } },
    {
      name: 'phone',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      },
    },
    {
      name: 'small-phone',
      testMatch: /smoke\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true },
    },
  ],
  webServer: remote
    ? undefined
    : {
        command: `npx wrangler dev --env dev --ip 127.0.0.1 --port ${port} --persist-to .wrangler/e2e --var PREVIEW_ACCESS_KEY:e2e-preview-key`,
        url: `http://127.0.0.1:${port}/healthz`,
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
