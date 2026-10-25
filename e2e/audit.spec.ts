import { readFileSync } from 'node:fs'
import { test, expect, type Page } from './support/test'
import { apiAs, createUser, uniqueEmail } from './support/api'
import { newApi } from './support/session'

/**
 * Audit trail screen: what people did shows up with who/when/where, filters narrow it, a record change shows
 * before/after, exports download (and are themselves recorded), retention is editable within limits, and the
 * whole thing is read-only and administrator-only.
 */

const rows = (page: Page) => page.getByTestId('audit-row')

test.describe('trail', () => {
  test('a client rename by Ops appears with before/after, who, address and browser', async ({ as }) => {
    const page = await as('Admin')
    const ops = await apiAs('Ops')
    const before = `Audit Before ${Date.now().toString(36)}`
    const after = `${before} Renamed`
    const created = await ops.post('/api/v1/clients', { data: { name: before } })
    const id = ((await created.json()) as { data: { id: string } }).data.id
    await ops.put(`/api/v1/clients/${id}`, { data: { name: after } })
    await ops.dispose()

    await page.goto('/admin/audit')
    await page.getByLabel('Search…').fill(`Client updated`)
    await expect(rows(page).first()).toBeVisible()

    // The most recent "Client updated" is the rename.
    await rows(page).first().click()
    const detail = page.getByTestId('audit-detail')
    await expect(detail).toContainText('ops@agency.local')
    await expect(detail).toContainText('Client')
    const change = detail.getByTestId('audit-change').filter({ hasText: 'name' })
    await expect(change).toContainText(before)
    await expect(change).toContainText(after)
    await expect(detail).toContainText('127.0.0.1')
    await expect(detail).toContainText(/Chrome|Unknown|Headless/i)
  })

  test('sign-ins are recorded, a failed one with its reason and never the password', async ({ as }) => {
    const page = await as('Admin')
    const api = await apiAs('Admin')
    const email = uniqueEmail('fail')
    const wrong = 'Wr0ng-Password-For-Test'
    const anonymous = await newApi()
    await anonymous.post('/api/v1/auth/login', { data: { email, password: wrong } })
    await anonymous.dispose()

    await page.goto('/admin/audit')
    await page.getByRole('combobox', { name: 'Action' }).click()
    await page.getByRole('option', { name: 'Failed sign-in' }).click()
    await page.getByLabel('Search…').fill('Failed sign-in')
    await expect(rows(page).first()).toBeVisible()
    await rows(page).first().click()
    const detail = page.getByTestId('audit-detail')
    await expect(detail).toContainText('unknown_user')
    await expect(detail).toContainText(email)
    await expect(detail).not.toContainText(wrong)

    // And the API agrees: the secret is nowhere in the trail.
    const all = JSON.stringify(await (await api.get('/api/v1/audit/logs?event=login_failed&perPage=100')).json())
    expect(all).not.toContain(wrong)
    await api.dispose()
  })

  test('the administration trail is a separate tab with its own events', async ({ as }) => {
    const page = await as('Admin')
    const admin = await apiAs('Admin')
    const user = await createUser(admin)
    await admin.dispose()

    await page.goto('/admin/audit')
    await page.getByRole('tab', { name: 'Administration' }).click()
    await page.getByLabel('Search…').fill(user.email)
    await expect(rows(page).first()).toContainText('Created an account')
    // Ordinary activity filters do not apply here, and ordinary rows do not leak in.
    await expect(page.getByRole('combobox', { name: 'Module' })).toHaveCount(0)
    await page.getByRole('tab', { name: 'Activity' }).click()
    await page.getByLabel('Search…').fill(user.email)
    await expect(rows(page)).toHaveCount(0)
  })

  test('filters narrow by user, module and date range, and can be cleared', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/audit')
    await expect(rows(page).first()).toBeVisible()
    const all = Number((await page.getByText(/^\d+ total$/).innerText()).split(' ')[0])

    // A future start date matches nothing.
    await page.getByLabel('From').fill('2099-01-01')
    await expect(rows(page)).toHaveCount(0)
    await expect(page.getByText('Nothing matches these filters.')).toBeVisible()

    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(page.getByText(/^\d+ total$/)).toHaveText(`${all} total`)

    // By user (a searchable list, server-side).
    await page.getByRole('combobox', { name: 'User' }).click()
    await page.locator('[data-slot="command-input"]').fill('Ops')
    await page.getByRole('option', { name: /ops@agency.local/ }).click()
    await expect(rows(page).first()).toBeVisible()
    await expect.poll(async () => (await rows(page).allInnerTexts()).every((text) => text.includes('ops@agency.local'))).toBe(true)

    // By module.
    await page.getByRole('combobox', { name: 'Module' }).click()
    await page.getByRole('option', { name: 'Sign-in' }).click()
    await expect.poll(async () => {
      const texts = await rows(page).allInnerTexts()
      return texts.length > 0 && texts.every((text) => /Sign-in/.test(text))
    }).toBe(true)
  })

  test('long trails are paged on the server', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/audit')
    const total = Number((await page.getByText(/^\d+ total$/).innerText()).split(' ')[0])
    test.skip(total <= 25, 'the isolated database has fewer than 26 audit rows')
    await expect(rows(page)).toHaveCount(25)
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByText(/Page 2 of/)).toBeVisible()
  })
})

test.describe('exports', () => {
  test('CSV downloads and the export is itself on the trail', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/audit')
    await page.getByRole('button', { name: 'Export' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'CSV' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('audit-activity.csv')
    const text = readFileSync(await file.path()!, 'utf8')
    expect(text).toContain('"Time (UTC)",Module,Event')

    const admin = await apiAs('Admin')
    const logged = (await (await admin.get('/api/v1/audit/logs?event=audit.exported')).json()) as { data: { causer: { email: string } }[] }
    expect(logged.data[0].causer.email).toBe('admin@agency.local')
    await admin.dispose()
  })

  test('PDF downloads as a PDF', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/audit')
    await page.getByRole('button', { name: 'Export' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'PDF' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('audit-activity.pdf')
    expect(readFileSync(await file.path()!).subarray(0, 4).toString()).toBe('%PDF')
  })
})

test.describe('retention', () => {
  test('limits are enforced and a valid change is saved', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/audit')
    await page.getByRole('button', { name: 'Retention' }).click()
    const dialog = page.locator('[data-slot="dialog-content"]')
    const activity = dialog.getByLabel('Keep activity for (days)')
    await expect(activity).toHaveValue('365')

    await activity.fill('10')
    await dialog.getByRole('button', { name: 'Save' }).click().catch(() => {})
    // Below the minimum: the browser's own range check or the API says no, and nothing changes.
    await expect(dialog).toHaveAttribute('data-state', 'open')
    const api = await apiAs('Admin')
    expect(((await (await api.get('/api/v1/audit/settings')).json()) as { retention: { activity_days: number } }).retention.activity_days).toBe(365)

    await activity.fill('400')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Retention saved.')).toBeVisible()
    expect(((await (await api.get('/api/v1/audit/settings')).json()) as { retention: { activity_days: number } }).retention.activity_days).toBe(400)

    // Restore the default.
    await api.put('/api/v1/audit/settings', { data: { activity_days: 365, admin_days: 1095 } })
    await api.dispose()
  })
})

test.describe('read-only and administrator-only', () => {
  test('the screen offers nothing that edits or deletes a row', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/audit')
    await expect(rows(page).first()).toBeVisible()
    const main = page.locator('main')
    await expect(main.getByRole('button', { name: /delete|remove|edit/i })).toHaveCount(0)
  })

  test('the API has no way to change the trail', async ({ as }) => {
    await as('Admin')
    const admin = await apiAs('Admin')
    for (const verb of ['put', 'patch', 'delete'] as const) {
      const res = await admin[verb]('/api/v1/audit/logs/1', { data: { description: 'tampered' } })
      expect([404, 405]).toContain(res.status())
    }
    expect((await admin.delete('/api/v1/audit/logs')).status()).toBe(405)
    await admin.dispose()
  })

  test('Ops cannot open the page or call the API', async ({ as }) => {
    const page = await as('Ops')
    await page.goto('/admin/audit')
    await expect(page.getByTestId('forbidden-page')).toBeVisible()
    const ops = await apiAs('Ops')
    expect((await ops.get('/api/v1/audit/logs')).status()).toBe(403)
    expect((await ops.post('/api/v1/audit/exports', { data: { format: 'csv' } })).status()).toBe(403)
    await ops.dispose()
  })
})
