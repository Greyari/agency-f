import { test, expect, type Page } from './support/test'

const content = (page: Page) => page.locator('[data-slot="dialog-content"]')

test.describe('Clients table', () => {
  test('is paged on the server instead of rendering every client', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/clients')
    const rows = page.locator('tbody tr')
    await expect(rows.first()).toBeVisible()
    expect(await rows.count()).toBeLessThanOrEqual(25)
    await expect(page.getByText(/Page 1 of \d+/)).toBeVisible()

    const firstOnPage1 = (await rows.first().locator('td').first().innerText()).trim()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByText(/Page 2 of \d+/)).toBeVisible()
    await expect(rows.first().locator('td').first()).not.toHaveText(firstOnPage1)
  })

  test('searching resets to page 1 and narrows the table', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/clients')
    await expect(page.locator('tbody tr').first()).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByText(/Page 2 of/)).toBeVisible()

    await page.getByPlaceholder('Search…').fill('nusantara')
    await expect(page.getByText(/Page 1 of/)).toBeVisible()
    await expect.poll(async () => (await page.locator('tbody tr td:first-child').allInnerTexts()).every((t) => /nusantara/i.test(t))).toBe(true)
  })
})

test.describe('Client form validation', () => {
  test('a duplicate name is reported under the Name field and the form stays open', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/clients')
    const firstName = page.locator('tbody tr').first().locator('td').first()
    await expect(firstName).toHaveText(/\S/) // skip the skeleton row
    const existing = (await firstName.innerText()).trim()

    await page.getByRole('button', { name: 'Register client' }).click()
    await expect(content(page)).toHaveAttribute('data-state', 'open')
    await content(page).getByLabel('Name *').fill(existing)
    await content(page).getByRole('button', { name: 'Save' }).click()

    const error = content(page).locator('[data-slot="field-error"]')
    await expect(error).toHaveText('A client with this name already exists.')
    await expect(content(page).getByLabel('Name *')).toHaveAttribute('aria-invalid', 'true')
    await expect(content(page)).toHaveAttribute('data-state', 'open')
  })

  test('the Save button is disabled while the request is in flight (no double submit)', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/clients')
    await page.getByRole('button', { name: 'Register client' }).click()
    await content(page).getByLabel('Name *').fill(`E2E Double ${Date.now()}`)

    let posts = 0
    await page.route('**/api/v1/clients', async (route) => {
      if (route.request().method() === 'POST') {
        posts++
        await new Promise((r) => setTimeout(r, 1200))
        await route.fulfill({ status: 201, contentType: 'application/json', body: '{"data":{"id":"x"}}' })
      } else await route.continue()
    })
    const save = content(page).getByRole('button', { name: /Sav/ })
    await save.click()
    await expect(save).toBeDisabled()
    await save.click({ force: true }).catch(() => {}) // a second click on a disabled button must not fire another POST
    await expect(content(page)).toBeHidden()
    await page.unroute('**/api/v1/clients')
    expect(posts).toBe(1)
  })
})
