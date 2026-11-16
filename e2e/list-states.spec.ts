import { test, expect } from './support/test'

/**
 * A failed list request must say so (with Retry) instead of falling through to the "no records" empty state,
 * which tells the user their data is gone.
 */
const LISTS = [
  { name: 'Board', path: '/job-orders?status=ongoing', api: /\/api\/v1\/job-orders(\?.*)?$/ },
  { name: 'Invoices', path: '/invoices', api: /\/api\/v1\/invoices(\?.*)?$/ },
  { name: 'Clients', path: '/clients', api: /\/api\/v1\/clients(\?.*)?$/ },
  { name: 'Vessels', path: '/reference/vessels', api: /\/api\/v1\/vessels(\?.*)?$/ },
  { name: 'Service catalog', path: '/reference/service-items', api: /\/api\/v1\/service-items(\?.*)?$/ },
]

for (const list of LISTS) {
  test(`${list.name}: a failed request shows an error with Retry, not the empty state`, async ({ as }) => {
    const page = await as('Admin')
    await page.route(list.api, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }))
    await page.goto(list.path)

    const error = page.locator('[data-slot="query-error"]').first()
    await expect(error).toBeVisible()
    await expect(error).toContainText('Could not load data.')
    await expect(page.getByText('No records found.')).toHaveCount(0)

    await page.unroute(list.api)
    await error.getByRole('button', { name: 'Retry' }).click()
    await expect(page.locator('tbody tr').first()).toBeVisible()
    await expect(page.locator('[data-slot="query-error"]')).toHaveCount(0)
  })
}
