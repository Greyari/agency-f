import { test, expect, type Page } from './support/test'

const content = (page: Page) => page.locator('[data-slot="dialog-content"]')

test.describe('Job orders', () => {
  test('an old /board link lands on the same tab of the job order board', async ({ as }) => {
    const page = await as('Ops')
    await page.goto('/board?status=ongoing')
    await expect(page).toHaveURL(/\/job-orders\?status=ongoing$/)
    await expect(page.getByRole('tab', { name: 'Ongoing' })).toHaveAttribute('data-state', 'active')
  })

  test('a new job order gets its number and keeps both PICs', async ({ as }) => {
    const page = await as('Ops')
    const vessel = `E2E MV PIC ${Date.now()}`
    await page.goto('/job-orders?status=enquiry')
    await page.getByRole('button', { name: 'New job order' }).click()
    await expect(content(page)).toHaveAttribute('data-state', 'open')

    await content(page).locator('input').first().fill(vessel)
    await content(page).getByRole('combobox', { name: 'Marketing PIC' }).click()
    await page.getByRole('option').first().click()
    // The closing list stays in the DOM while it animates out and comes first in DOM order: wait until it is gone
    // before opening the next one, or option(1) can land on the Marketing list and leave Ops empty.
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    await content(page).getByRole('combobox', { name: 'Ops PIC' }).click()
    await page.getByRole('option').nth(1).click()
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    await content(page).getByRole('button', { name: 'Save' }).click()
    await expect(content(page)).toHaveCount(0)

    await page.getByPlaceholder('Search…').fill(vessel)
    const row = page.locator('tbody tr').filter({ hasText: vessel })
    await expect(row.locator('td').first()).toHaveText(/^\d{4}\/AST\.JO\/\d{4}$/)
    const picCell = (await row.locator('td').nth(6).innerText()).trim()
    expect(picCell).toContain('·')

    await row.getByRole('button', { name: /details/i }).click()
    await page.getByRole('button', { name: 'Edit' }).click()
    const [marketing] = picCell.split(' · ')
    await expect(content(page).getByRole('combobox', { name: 'Marketing PIC' })).toContainText(marketing)
  })
})
