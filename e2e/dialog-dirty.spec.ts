import { test, expect, type Page } from './support/test'

/**
 * Unsaved-changes confirmation. Dismissing a form dialog by backdrop click, Escape or the X asks first
 * when the form was edited; a pristine form closes at once; the page's own Cancel button is an explicit
 * discard and never asks.
 */

const content = (page: Page) => page.locator('[data-slot="dialog-content"]')

// The bench is the "New job order" form: a plain first field (the vessel) and a searchable list (the client) in a modal.
async function openJobOrderDialog(page: Page) {
  await page.goto('/job-orders?status=enquiry')
  await page.getByRole('button', { name: 'New job order' }).click()
  await expect(content(page)).toHaveAttribute('data-state', 'open')
}

const vesselName = (page: Page) => content(page).locator('input').first()

test.describe('Unsaved-changes confirmation', () => {
  test('a pristine form closes on backdrop click without asking', async ({ as }) => {
    const page = await as('Admin')
    await openJobOrderDialog(page)
    await page.mouse.click(8, 8)
    await expect(content(page)).toBeHidden()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  })

  test('an edited form asks before closing; keep editing preserves the input', async ({ as }) => {
    const page = await as('Admin')
    await openJobOrderDialog(page)
    await vesselName(page).fill('E2E-DIRTY-1')

    await page.keyboard.press('Escape')
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toBeVisible()
    await expect(confirm).toContainText('Discard your changes?')

    await confirm.getByRole('button', { name: 'Keep editing' }).click()
    await expect(confirm).toBeHidden()
    await expect(content(page)).toHaveAttribute('data-state', 'open')
    await expect(vesselName(page)).toHaveValue('E2E-DIRTY-1')
  })

  test('backdrop click on an edited form asks, and Discard closes it', async ({ as }) => {
    const page = await as('Admin')
    await openJobOrderDialog(page)
    await vesselName(page).fill('E2E-DIRTY-2')

    await page.mouse.click(8, 8)
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: 'Discard changes' }).click()
    await expect(content(page)).toBeHidden()
    await expect(confirm).toBeHidden()

    // Re-opening starts from a clean slate and is not dirty again.
    await page.getByRole('button', { name: 'New job order' }).click()
    await expect(content(page)).toHaveAttribute('data-state', 'open')
    await expect(vesselName(page)).toHaveValue('')
    await page.keyboard.press('Escape')
    await expect(content(page)).toBeHidden()
  })

  test('the Cancel button discards without asking', async ({ as }) => {
    const page = await as('Admin')
    await openJobOrderDialog(page)
    await vesselName(page).fill('E2E-DIRTY-3')
    await content(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(content(page)).toBeHidden()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  })

  test('with a Select open, Escape closes the list; the next Escape asks about the edit', async ({ as }) => {
    const page = await as('Admin')
    await openJobOrderDialog(page)
    await vesselName(page).fill('E2E-DIRTY-4')
    await content(page).locator('[role="combobox"]').first().click()
    await expect(page.locator('[role="listbox"]')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(content(page)).toHaveAttribute('data-state', 'open')

    await page.keyboard.press('Escape')
    await expect(page.getByRole('alertdialog')).toBeVisible()
  })

  test('a successful save closes the form without asking', async ({ as }) => {
    const page = await as('Admin')
    const name = `E2E Dirty Client ${Date.now()}`
    await page.goto('/clients')
    await page.getByRole('button', { name: 'Register client' }).click()
    await expect(content(page)).toHaveAttribute('data-state', 'open')
    await content(page).locator('input').first().fill(name)
    await content(page).getByRole('button', { name: 'Save' }).click()
    await expect(content(page)).toBeHidden()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    // The table is paged and sorted by name, so a new client is not necessarily on page 1: find it.
    await page.getByPlaceholder('Search…').fill(name)
    await expect(page.getByText(name)).toBeVisible()

    // Clean up through the API so the fixture database stays the size the other specs expect.
    const res = await page.request.get('/api/v1/clients', {
      params: { search: name },
      headers: { Authorization: `Bearer ${await accessToken(page)}` },
    })
    const rows = ((await res.json()) as { data: { id: string }[] }).data
    for (const row of rows) {
      await page.request.delete(`/api/v1/clients/${row.id}`, { headers: { Authorization: `Bearer ${await accessToken(page)}` } })
    }
  })
})

async function accessToken(page: Page): Promise<string> {
  return page.evaluate(() => (JSON.parse(localStorage.getItem('agency-auth') ?? '{}') as { state?: { accessToken?: string } }).state?.accessToken ?? '')
}
