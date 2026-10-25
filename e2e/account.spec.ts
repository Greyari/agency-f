import { test, expect } from './support/test'
import { apiAs, contextAs, createUser, settle } from './support/api'

/** Self-service: profile (name, phone, language), password, and that none of it can reach anyone else. */

test.describe('profile', () => {
  test.describe.configure({ mode: 'serial' })

  test('name and phone are saved and survive a reload; the menu follows the new name', async ({ as }) => {
    const page = await as('PR')
    const stamp = `PR E2E ${Date.now().toString(36)}`
    await page.goto('/account')

    await page.getByLabel('Name *').fill(stamp)
    await page.getByLabel('Phone').fill('+62 778 123456')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Profile saved.')).toBeVisible()

    await page.reload()
    await expect(page.getByLabel('Name *')).toHaveValue(stamp)
    await expect(page.getByLabel('Phone')).toHaveValue('+62 778 123456')
    await expect(page.locator('[data-slot="sidebar-footer"]').getByText(stamp)).toBeVisible()
  })

  test('a bad phone number is reported under the field', async ({ as }) => {
    const page = await as('PR')
    await page.goto('/account')
    await page.getByLabel('Phone').fill('call me maybe')
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.locator('[data-slot="field-error"]')).toBeVisible()
    await expect(page.getByLabel('Phone')).toHaveAttribute('aria-invalid', 'true')
  })

  test('the language choice applies at once and is remembered for the account', async ({ as }) => {
    const page = await as('PR')
    await page.goto('/account')

    await page.getByRole('combobox', { name: /language/i }).click()
    await page.getByRole('option', { name: 'Bahasa Indonesia' }).click()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('heading', { name: 'Akun saya' })).toBeVisible()

    // Back to "use the browser's language" so the other specs keep reading English.
    await page.getByRole('combobox', { name: /bahasa/i }).click()
    await page.getByRole('option', { name: 'Ikuti bahasa browser' }).click()
    await page.getByRole('button', { name: 'Simpan' }).click()
    await page.evaluate(() => localStorage.setItem('i18nextLng', 'en'))
    await page.reload()
    await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible()
  })

  test('there is no way to change the role or e-mail from the profile', async ({ as }) => {
    const page = await as('PR')
    await page.goto('/account')
    await expect(page.locator('#account-email')).toBeDisabled()
    await expect(page.getByRole('combobox', { name: /role/i })).toHaveCount(0)

    // And the API ignores a hand-made request that tries.
    const api = await apiAs('PR')
    const res = await api.put('/api/v1/auth/profile', { data: { name: 'PR', role: 'Admin', email: 'x@evil.test' } })
    expect(res.ok()).toBe(true)
    expect(((await res.json()) as { role: string; email: string }).role).toBe('PR')
    expect(((await res.json()) as { email: string }).email).toBe('pr@agency.local')
    await api.dispose()
  })
})

test.describe('password', () => {
  test('wrong current password and weak new passwords are field errors; a good one works and ends other sessions', async ({ browser }) => {
    const admin = await apiAs('Admin')
    const user = await createUser(admin)
    const password = await settle(user.email, user.temporaryPassword, 'FirstChosen99Pw')
    await admin.dispose()

    const { context } = await contextAs(browser, user.email, password)
    const other = await contextAs(browser, user.email, password) // a second device that must be signed out
    const page = await context.newPage()
    try {
      await page.goto('/account')
      await page.getByRole('tab', { name: 'Security' }).click()
      await page.getByRole('button', { name: 'Change password' }).click()
      const dialog = page.locator('[data-slot="dialog-content"]')

      await dialog.getByLabel('Current password', { exact: true }).fill('definitely-wrong')
      await dialog.getByLabel('New password', { exact: true }).fill('AnotherGood99Pw')
      await dialog.getByLabel('Confirm new password').fill('AnotherGood99Pw')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(dialog.locator('[data-slot="field-error"]').first()).toContainText(/incorrect/i)

      await dialog.getByLabel('Current password', { exact: true }).fill(password)
      await dialog.getByLabel('New password', { exact: true }).fill('weak')
      await dialog.getByLabel('Confirm new password').fill('weak')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(dialog.locator('[data-slot="field-error"]').first()).toBeVisible()
      await expect(dialog).toHaveAttribute('data-state', 'open')

      await dialog.getByLabel('New password', { exact: true }).fill('AnotherGood99Pw')
      await dialog.getByLabel('Confirm new password').fill('AnotherGood99Pw')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText(/Password changed/)).toBeVisible()
      await expect(dialog).toBeHidden()

      // The other device's session ended.
      const stale = await other.context.newPage()
      await stale.goto('/dashboard')
      await expect(stale).toHaveURL(/\/login$/)
    } finally {
      await context.close()
      await other.context.close()
    }
  })

  test('a temporary password forces a new one before anything else works', async ({ browser }) => {
    const admin = await apiAs('Admin')
    const user = await createUser(admin)
    await admin.dispose()

    const { context } = await contextAs(browser, user.email, user.temporaryPassword)
    const page = await context.newPage()
    try {
      await page.goto('/dashboard')
      const dialog = page.locator('[data-slot="dialog-content"]')
      await expect(dialog.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()

      // It cannot be dismissed: no close button, Escape and a backdrop click do nothing.
      await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await page.mouse.click(8, 8)
      await expect(dialog).toBeVisible()

      await dialog.getByLabel('Current password', { exact: true }).fill(user.temporaryPassword)
      await dialog.getByLabel('New password', { exact: true }).fill('MyOwnChoice2026Pw')
      await dialog.getByLabel('Confirm new password').fill('MyOwnChoice2026Pw')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(dialog).toBeHidden()

      await page.goto('/clients')
      await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
      await expect(page.getByTestId('forbidden-page')).toHaveCount(0)
    } finally {
      await context.close()
    }
  })
})
