import { test as base, expect, type Page } from '@playwright/test'
import { authFile, type SeedRole } from './session'

interface WorkerFixtures {
  /**
   * `as('Admin')` returns a page already signed in as that role. The page is created once per worker and
   * reused: on slow Windows machines creating a Chromium page costs 15-20 s, which would otherwise be paid
   * by every test. Each spec starts with page.goto(), which fully reloads the SPA, so no UI state leaks.
   * Specs that revoke tokens, sign out or need a pristine context must create their own with browser.newContext().
   */
  as: (role: SeedRole) => Promise<Page>
}

export const test = base.extend<object, WorkerFixtures>({
  as: [
    async ({ browser }, use, workerInfo) => {
      const opts = workerInfo.project.use
      const pages = new Map<SeedRole, Page>()
      await use(async (role) => {
        let page = pages.get(role)
        if (!page || page.isClosed()) {
          const context = await browser.newContext({
            storageState: authFile(role),
            baseURL: opts.baseURL,
            locale: opts.locale,
            viewport: opts.viewport,
            hasTouch: opts.hasTouch,
            isMobile: opts.isMobile,
          })
          page = await context.newPage()
          pages.set(role, page)
        }
        return page
      })
      for (const page of pages.values()) await page.context().close()
    },
    { scope: 'worker' },
  ],
})

// Shared pages are not covered by Playwright's per-test screenshot, so attach one ourselves on failure.
test.afterEach(async ({ as }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return
  for (const role of ['Admin', 'Ops', 'Finance', 'PR'] as SeedRole[]) {
    const page = await as(role).catch(() => null)
    if (!page || page.url() === 'about:blank') continue
    await testInfo.attach(`failure-${role}.png`, { body: await page.screenshot().catch(() => Buffer.alloc(0)), contentType: 'image/png' })
  }
})

export { expect }
export type { Page }
