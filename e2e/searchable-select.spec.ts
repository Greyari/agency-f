import { test, expect, type Page } from './support/test'

/**
 * SearchableSelect against the 1,500-client / 400-job-order fixture (E2eFixtureSeeder).
 * It proves the list is searched and paged on the SERVER (the DOM never holds the whole table), that
 * keyboard and screen-reader semantics hold, and that all of it works inside a modal.
 */

const content = (page: Page) => page.locator('[data-slot="dialog-content"]')
const options = (page: Page) => page.locator('[role="option"]')
const searchBox = (page: Page) => page.locator('[data-slot="command-input"]')

async function openInvoiceDialog(page: Page) {
  await page.goto('/invoices')
  await page.getByRole('button', { name: 'New invoice' }).click()
  await expect(content(page)).toHaveAttribute('data-state', 'open')
}

// Type/Currency stay plain Selects (static and short); Client is the 1,500-row list.
const client =(page: Page) => content(page).getByRole('combobox', { name: 'Client' })

test.describe('SearchableSelect (server-side)', () => {
  test('opens with one page of results, not the whole table', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await expect(options(page).first()).toBeVisible()
    expect(await options(page).count()).toBe(20)
  })

  test('typing searches on the server and narrows the list', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await expect(options(page).first()).toBeVisible()

    const request = page.waitForRequest((r) => r.url().includes('/api/v1/clients') && r.url().includes('search=nusantara'))
    await searchBox(page).fill('nusantara')
    await request

    await expect.poll(async () => (await options(page).allInnerTexts()).every((t) => /nusantara/i.test(t))).toBe(true)
    expect(await options(page).count()).toBeGreaterThan(0)
  })

  test('scrolling to the bottom loads the next page', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await expect(options(page)).toHaveCount(20)

    await page.locator('[data-slot="command-list"]').evaluate((el) => { el.scrollTop = el.scrollHeight })
    await expect.poll(() => options(page).count()).toBeGreaterThan(20)
  })

  test('shows an empty state for a search with no match', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await searchBox(page).fill('zzzz-no-such-client')
    await expect(page.getByText('No results.')).toBeVisible()
    await expect(options(page)).toHaveCount(0)
  })

  test('shows a loading state while the request is in flight', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await page.route('**/api/v1/clients?**', async (route) => {
      await new Promise((r) => setTimeout(r, 1500))
      await route.continue()
    })
    await client(page).click()
    await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible()
    await expect(options(page).first()).toBeVisible({ timeout: 15_000 })
    await page.unroute('**/api/v1/clients?**')
  })

  test('shows an error with a working Retry', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await page.route('**/api/v1/clients?**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }))
    await client(page).click()
    await expect(page.getByRole('alert')).toContainText('Could not load the list.')

    await page.unroute('**/api/v1/clients?**')
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(options(page).first()).toBeVisible()
  })

  test('picking applies the value, remembers it, and can be cleared', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await searchBox(page).fill('nusantara')
    await expect(options(page).first()).toContainText(/nusantara/i)
    const label = (await options(page).first().locator('span.truncate').first().innerText()).trim()
    await options(page).first().click()

    // Popover closed, modal still open, trigger shows the picked label...
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    await expect(content(page)).toHaveAttribute('data-state', 'open')
    await expect(client(page)).toContainText(label)

    // ...and still shows it after reopening on a fresh (unsearched) page 1 that does not contain it.
    await client(page).click()
    await expect(options(page).first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(client(page)).toContainText(label)

    await content(page).getByRole('button', { name: 'Clear selection' }).first().click()
    await expect(client(page)).not.toContainText(label)
  })

  test('picking a client fills "Billed to" when it is empty', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await searchBox(page).fill('nusantara')
    const label = (await options(page).first().locator('span.truncate').first().innerText()).trim()
    await options(page).first().click()
    // The <Label> is not wired to its input, so find the field through the label text.
    await expect(content(page).getByText('Billed to', { exact: true }).locator('..').locator('input')).toHaveValue(label)
  })

  test('the saved value of an edited record is labelled even when it is not on page 1', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/job-orders?status=ongoing')
    const firstRow = page.locator('tbody tr').first()
    await expect(firstRow).toBeVisible()
    // The first row is a one-cell skeleton until the list arrives: wait for the real owner cell.
    // Column 0 is the JO number, so the client is the third cell.
    const ownerCell = firstRow.locator('td').nth(2)
    await expect(ownerCell).toHaveText(/\S/)
    const owner = (await ownerCell.innerText()).trim()
    await firstRow.getByRole('button', { name: /details/i }).click()
    await page.getByRole('button', { name: 'Edit' }).click()

    await expect(content(page).getByRole('combobox', { name: 'Client' })).toContainText(owner)
  })
})

test.describe('SearchableSelect (in memory) and keyboard', () => {
  test('category list filters as you type', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    const category = content(page).getByRole('combobox', { name: 'Category' })
    await category.click()
    await expect(options(page).first()).toBeVisible()
    const total = await options(page).count()
    const first = (await options(page).first().innerText()).trim()

    await searchBox(page).fill(first.slice(0, 3).toUpperCase()) // case-insensitive
    await expect(options(page).filter({ hasText: first })).toHaveCount(1)
    expect(await options(page).count()).toBeLessThanOrEqual(total)
  })

  test('keyboard: arrows move, Home/End jump, Enter picks, Escape closes only the list', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).focus()
    await page.keyboard.press('Enter') // opens the list; focus lands in the search box
    await expect(options(page).first()).toBeVisible()
    await expect(searchBox(page)).toBeFocused()

    await page.keyboard.press('ArrowDown')
    const second = (await options(page).nth(1).locator('span.truncate').first().innerText()).trim()
    await expect(options(page).nth(1)).toHaveAttribute('aria-selected', 'true')

    await page.keyboard.press('End')
    await expect(options(page).last()).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Home')
    await expect(options(page).first()).toHaveAttribute('aria-selected', 'true')

    await page.keyboard.press('Escape')
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    await expect(content(page)).toHaveAttribute('data-state', 'open')
    await expect(client(page)).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(options(page).first()).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    await expect(client(page)).toContainText(second)
  })

  test('a click outside the list but inside the modal closes only the list', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await expect(options(page).first()).toBeVisible()
    const title = await content(page).locator('[data-slot="dialog-title"]').boundingBox()
    await page.mouse.click(title!.x + 4, title!.y + 4)
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    await expect(content(page)).toHaveAttribute('data-state', 'open')
  })

  test('the list stays inside the viewport and scrolls with the wheel inside a modal', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await client(page).click()
    await expect(options(page)).toHaveCount(20)

    const popover = await page.locator('[data-slot="popover-content"]').boundingBox()
    const viewport = page.viewportSize()!
    expect(popover!.y + popover!.height).toBeLessThanOrEqual(viewport.height + 1)

    const list = page.locator('[data-slot="command-list"]')
    const box = (await list.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  })

  test('the combobox exposes ARIA state', async ({ as }) => {
    const page = await as('Admin')
    await openInvoiceDialog(page)
    await expect(client(page)).toHaveAttribute('aria-haspopup', 'listbox')
    await expect(client(page)).toHaveAttribute('aria-expanded', 'false')
    await client(page).click()
    await expect(client(page)).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('[role="listbox"]')).toBeVisible()
    await expect(options(page).first()).toHaveAttribute('role', 'option')
  })
})
