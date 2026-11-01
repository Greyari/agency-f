import { test, expect } from './support/test'
import type { SeedRole } from './support/session'
import { apiAs } from './support/api'

/**
 * Access control as a person meets it: a page they may not use says 403 (it does not silently bounce them), the menu
 * shows only what they can open, an unknown address says 404, and the API refuses what the screen hides.
 * Admin edits the role × capability matrix on the Roles screen and the effect reaches the other roles.
 */

const FORBIDDEN: Record<SeedRole, string[]> = {
  Admin: [],
  Ops: ['/admin/users', '/admin/roles', '/admin/audit', '/reports/revenue', '/dashboard/executive'],
  Finance: ['/admin/users', '/admin/roles', '/admin/audit'],
  PR: ['/admin/users', '/admin/roles', '/admin/audit', '/reports/revenue', '/dashboard/executive'],
}
const ALLOWED: Record<SeedRole, string[]> = {
  Admin: ['/admin/users', '/admin/roles', '/admin/audit', '/reports/revenue', '/dashboard/executive', '/account'],
  Ops: ['/job-orders', '/clients', '/invoices', '/account'],
  Finance: ['/reports/revenue', '/dashboard/executive', '/invoices', '/account'],
  PR: ['/job-orders', '/invoices', '/clients', '/account'],
}

for (const role of Object.keys(FORBIDDEN) as SeedRole[]) {
  test.describe(`${role}`, () => {
    for (const path of FORBIDDEN[role]) {
      test(`opening ${path} shows the 403 page`, async ({ as }) => {
        const page = await as(role)
        await page.goto(path)
        await expect(page.getByTestId('forbidden-page')).toBeVisible()
        await expect(page.getByRole('heading', { name: 'You do not have access' })).toBeVisible()
        expect(new URL(page.url()).pathname, 'no silent redirect').toBe(path)
      })
    }

    for (const path of ALLOWED[role]) {
      test(`opening ${path} works`, async ({ as }) => {
        const page = await as(role)
        await page.goto(path)
        await expect(page.locator('main h1, main h2').first()).toBeVisible()
        await expect(page.getByTestId('forbidden-page')).toHaveCount(0)
      })
    }
  })
}

test.describe('menu', () => {
  const link = (page: import('@playwright/test').Page, href: string) => page.locator(`a[href="${href}"]`)

  test('Admin sees the whole Administration group', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/dashboard')
    for (const href of ['/admin/users', '/admin/roles', '/admin/audit', '/reports/revenue', '/dashboard/executive']) {
      await expect(link(page, href).first()).toBeVisible()
    }
  })

  test('Ops sees operations but neither reports nor administration', async ({ as }) => {
    const page = await as('Ops')
    await page.goto('/dashboard')
    await expect(link(page, '/job-orders').first()).toBeVisible()
    for (const href of ['/admin/users', '/admin/roles', '/admin/audit', '/reports/revenue', '/dashboard/executive']) {
      await expect(link(page, href)).toHaveCount(0)
    }
  })

  test('Finance sees reports but not administration', async ({ as }) => {
    const page = await as('Finance')
    await page.goto('/dashboard')
    await expect(link(page, '/reports/revenue').first()).toBeVisible()
    await expect(link(page, '/admin/users')).toHaveCount(0)
  })
})

test('an unknown address says 404, not a silent redirect', async ({ as }) => {
  const page = await as('Ops')
  await page.goto('/no/such/page')
  await expect(page.getByTestId('not-found-page')).toBeVisible()
})

test('the API refuses what the menu hides (a direct call is not a way around the screen)', async ({ as }) => {
  await as('Ops') // make sure the storage state exists
  const ops = await apiAs('Ops')
  for (const path of ['/api/v1/users', '/api/v1/audit/logs', '/api/v1/admin/permissions', '/api/v1/reports/revenue']) {
    expect((await ops.get(path)).status(), path).toBe(403)
  }
  expect((await ops.post('/api/v1/invoices', { data: {} })).status()).toBe(403)
  await ops.dispose()
})

test.describe('Roles screen', () => {
  test.describe.configure({ mode: 'serial' })

  test('the matrix shows every capability, Admin locked on, administration rows locked', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/roles')
    const matrix = page.getByTestId('permission-matrix')
    await expect(matrix).toBeVisible()
    await expect(matrix.locator('tbody tr[data-testid^="cap-"]')).toHaveCount(15)

    const adminBox = page.getByRole('checkbox', { name: 'reports.view — Admin' })
    await expect(adminBox).toBeChecked()
    await expect(adminBox).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: 'users.manage — Finance' })).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: 'reports.view — Ops' })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  test('granting a capability reaches that role, revoking it takes it away again', async ({ as }) => {
    const admin = await as('Admin')
    const ops = await as('Ops')
    const box = admin.getByRole('checkbox', { name: 'reports.view — Ops' })

    try {
      // Before: Ops cannot open the revenue report.
      await ops.goto('/reports/revenue')
      await expect(ops.getByTestId('forbidden-page')).toBeVisible()

      // Admin grants it.
      await admin.goto('/admin/roles')
      await box.check()
      await expect(admin.getByRole('button', { name: 'Save' })).toBeEnabled()
      await admin.getByRole('button', { name: 'Save' }).click()
      await expect(admin.getByText('Permissions saved.')).toBeVisible()
      await admin.reload()
      await expect(box).toBeChecked()

      // After: Ops opens it, and the menu shows it (the app re-reads its capabilities on load).
      await ops.goto('/reports/revenue')
      await expect(ops.getByTestId('forbidden-page')).toHaveCount(0)
      await expect(ops.locator('a[href="/reports/revenue"]').first()).toBeVisible()
    } finally {
      // Restore, whatever happened above, so the other specs see the default matrix.
      await admin.goto('/admin/roles')
      if (await box.isChecked()) {
        await box.uncheck()
        await admin.getByRole('button', { name: 'Save' }).click()
        await expect(admin.getByText('Permissions saved.')).toBeVisible()
      }
    }

    await ops.goto('/reports/revenue')
    await expect(ops.getByTestId('forbidden-page')).toBeVisible()
  })

  test('unsaved edits can be discarded', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/roles')
    const box = page.getByRole('checkbox', { name: 'clients.delete — Ops' })
    await box.check()
    await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled()
    await page.getByRole('button', { name: 'Discard changes' }).click()
    await expect(box).not.toBeChecked()
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})
