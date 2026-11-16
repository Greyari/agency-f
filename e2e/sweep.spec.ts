import { test, expect, type Page } from './support/test'
import type { SeedRole } from './support/session'
import { apiAs } from './support/api'

/**
 * Page sweep: every route, for the roles allowed to open it, at desktop and tablet width.
 * A page must load without console errors/warnings, uncaught exceptions, failed API calls or horizontal
 * overflow. This is the safety net for "something broke on a page nobody opened today".
 */

const ROUTES: { path: string; roles: SeedRole[] }[] = [
  { path: '/dashboard', roles: ['Admin', 'Ops', 'Finance', 'PR'] },
  { path: '/dashboard/executive', roles: ['Admin', 'Finance'] },
  { path: '/job-orders?status=enquiry', roles: ['Admin', 'Ops', 'Finance', 'PR'] },
  { path: '/job-orders?status=ongoing', roles: ['Admin', 'Ops', 'Finance', 'PR'] },
  // `:first` = the first job order the board lists (the fixture's ids are generated, so the path cannot be written down).
  { path: '/job-orders/:first', roles: ['Admin', 'Ops', 'Finance', 'PR'] },
  { path: '/invoices', roles: ['Admin', 'Ops', 'Finance', 'PR'] },
  { path: '/clients', roles: ['Admin', 'Ops', 'Finance', 'PR'] },
  { path: '/reference/vessels', roles: ['Admin', 'Ops'] },
  { path: '/reference/invoice-line-categories', roles: ['Admin', 'Finance'] },
  { path: '/reference/service-items', roles: ['Admin', 'Ops', 'Finance', 'PR'] },
  { path: '/reports/revenue', roles: ['Admin', 'Finance'] },
  { path: '/admin/users', roles: ['Admin'] },
  { path: '/settings/billing', roles: ['Admin'] },
]

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'tablet', width: 820, height: 1180 },
]

/** Swaps `:first` for the id of the first job order the API lists, as seen by `role`. */
async function resolve(path: string, role: SeedRole): Promise<string> {
  if (!path.includes(':first')) return path
  const api = await apiAs(role)
  const res = await api.get('/api/v1/job-orders', { params: { status: 'enquiry,ongoing,departed', compact: 1, perPage: 1 } })
  const first = ((await res.json()) as { data: { id: string }[] }).data[0]
  await api.dispose()
  expect(first, 'the fixture has at least one job order').toBeTruthy()
  return path.replace(':first', first.id)
}

interface Findings {
  console: string[]
  exceptions: string[]
  badResponses: string[]
}

function watch(page: Page): { findings: Findings; stop: () => void } {
  const findings: Findings = { console: [], exceptions: [], badResponses: [] }
  const onConsole = (m: import('@playwright/test').ConsoleMessage) => {
    if (['error', 'warning'].includes(m.type())) findings.console.push(`${m.type()}: ${m.text().slice(0, 240)}`)
  }
  const onError = (e: Error) => findings.exceptions.push(e.message.slice(0, 240))
  const onResponse = (r: import('@playwright/test').Response) => {
    if (r.status() >= 400 && r.url().includes('/api/')) findings.badResponses.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`)
  }
  page.on('console', onConsole)
  page.on('pageerror', onError)
  page.on('response', onResponse)
  return { findings, stop: () => { page.off('console', onConsole); page.off('pageerror', onError); page.off('response', onResponse) } }
}

for (const viewport of VIEWPORTS) {
  test.describe(`sweep @ ${viewport.name}`, () => {
    for (const route of ROUTES) {
      for (const role of route.roles) {
        test(`${role} ${route.path}`, async ({ as }) => {
          const page = await as(role)
          await page.setViewportSize({ width: viewport.width, height: viewport.height })
          const { findings, stop } = watch(page)
          try {
            await page.goto(await resolve(route.path, role))
            await page.waitForLoadState('networkidle')
            await expect(page.locator('main h1, main h2').first()).toBeVisible()

            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
            expect(overflow, 'horizontal page overflow (px)').toBeLessThanOrEqual(1)
            expect(findings, JSON.stringify(findings, null, 2)).toEqual({ console: [], exceptions: [], badResponses: [] })
          } finally {
            stop()
            await page.setViewportSize({ width: 1280, height: 800 })
          }
        })
      }
    }
  })
}
