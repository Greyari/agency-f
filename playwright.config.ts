import { defineConfig } from '@playwright/test'

/**
 * E2E runs against a live stack: the SPA (Vite, 5177) proxying to an API on an ISOLATED database.
 * Never point this at the demo database — the specs create and delete rows.
 * See e2e/README.md for how to start the isolated stack and which env vars are required.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 90_000, // the first test of a worker pays ~20 s to create a browser page on slow Windows machines
  expect: { timeout: 8_000 },
  // One worker: the API runs on PHP's single-threaded built-in server and the specs share fixtures.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5177',
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
      grepInvert: /@touch/,
    },
    {
      // Touch emulation: Radix Select commits on pointerup, so a tablet can "click through" a list.
      name: 'tablet-touch',
      use: { browserName: 'chromium', viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
      grep: /@touch/,
    },
  ],
})
