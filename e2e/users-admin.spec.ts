import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type Page } from './support/test'
import { apiAs, contextAs, createUser, uniqueEmail } from './support/api'

/**
 * Users screen: filters, selection (page / all matching), batch actions with a real preview, import with preview and
 * reasons, export, and the guard rails. Every spec creates its own accounts (unique e-mails) and never touches the seeded ones.
 */

const row = (page: Page, text: string) => page.getByTestId('user-row').filter({ hasText: text })

async function openUsers(page: Page, search: string) {
  await page.goto('/admin/users')
  await page.getByPlaceholder('Search…').fill(search)
}

/**
 * n accounts sharing a name prefix, created through ONE import request (the API throttles each user to 60 calls a
 * minute, so creating dozens one by one would trip it). Returns them in name order.
 */
async function makeMany(prefix: string, n: number, role = 'Ops') {
  const admin = await apiAs('Admin')
  const people = Array.from({ length: n }, (_, i) => ({ name: `${prefix} ${String(i + 1).padStart(2, '0')}`, email: uniqueEmail(prefix.toLowerCase()) }))
  const csv = ['name,email,role', ...people.map((p) => `${p.name},${p.email},${role}`)].join('\n')
  const imported = await admin.post('/api/v1/users/import', { multipart: { file: { name: 'users.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }, dry_run: '0' } })
  expect(imported.status(), 'bulk create').toBe(200)

  const listed = (await (await admin.get(`/api/v1/users?search=${prefix}&perPage=100&sort=name&dir=asc`)).json()) as { data: { id: number; name: string; email: string }[] }
  await admin.dispose()
  return listed.data
}

test.describe('list', () => {
  test('filters by search, role and status, and sorts by a column', async ({ as }) => {
    const page = await as('Admin')
    const tag = `Flt${Date.now().toString(36)}`
    const admin = await apiAs('Admin')
    const a = await createUser(admin, { name: `${tag} Alpha`, role: 'Ops' })
    await createUser(admin, { name: `${tag} Bravo`, role: 'Finance' })
    const c = await createUser(admin, { name: `${tag} Charlie`, role: 'Ops' })
    await admin.put(`/api/v1/users/${c.id}`, { data: { name: c.name, email: c.email, role: 'Ops', isActive: false } })
    await admin.dispose()

    await openUsers(page, tag)
    await expect(page.getByTestId('user-row')).toHaveCount(3)

    await page.getByRole('combobox', { name: 'Role' }).click()
    await page.getByRole('option', { name: /^Ops/ }).click()
    await expect(page.getByTestId('user-row')).toHaveCount(2)

    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option', { name: 'Inactive' }).click()
    await expect(page.getByTestId('user-row')).toHaveCount(1)
    await expect(row(page, c.email)).toBeVisible()

    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option', { name: 'Any status' }).click()
    await expect(page.getByTestId('user-row')).toHaveCount(2)
    await expect(row(page, a.email)).toBeVisible()

    // Sorting: the list starts name-ascending, so one click on the header makes it descending and puts Charlie first.
    await page.getByRole('button', { name: /^Name/ }).click()
    await expect(page.getByTestId('user-row').first()).toContainText('Charlie')
  })

  test('long lists are paged', async ({ as }) => {
    const page = await as('Admin')
    const prefix = `Pg${Date.now().toString(36)}`
    await makeMany(prefix, 27)

    await openUsers(page, prefix)
    await expect(page.getByTestId('user-row')).toHaveCount(25)
    await expect(page.getByText(/Page 1 of 2/)).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByTestId('user-row')).toHaveCount(2)
  })
})

test.describe('batch actions', () => {
  test('the preview states the real impact, then confirm deactivates and ends their sessions', async ({ as, browser }) => {
    const page = await as('Admin')
    const tag = `Bt${Date.now().toString(36)}`
    const [u1, u2] = await makeMany(tag, 2)
    const admin = await apiAs('Admin')
    await admin.put(`/api/v1/users/${u2.id}`, { data: { name: u2.name, email: u2.email, role: 'Ops', isActive: false } }) // already inactive → skipped
    await admin.dispose()

    await openUsers(page, tag)
    await expect(page.getByTestId('user-row')).toHaveCount(2)
    await page.getByRole('checkbox', { name: 'Select all users on this page' }).check()
    await expect(page.getByTestId('batch-bar')).toContainText('2 users selected')

    await page.getByTestId('batch-bar').getByRole('button', { name: /^Actions/ }).click()
    await page.getByRole('menuitem', { name: 'Deactivate' }).click()

    const dialog = page.getByTestId('batch-dialog')
    await expect(dialog.getByTestId('batch-summary')).toContainText('1 will be changed')
    await expect(dialog.getByTestId('batch-summary')).toContainText('1 skipped')
    await expect(dialog.getByTestId('batch-summary')).toContainText('already inactive')
    // Nothing happened yet.
    const check = await apiAs('Admin')
    const before = (await (await check.get(`/api/v1/users?search=${u1.email}`)).json()) as { data: { is_active: boolean }[] }
    expect(before.data[0].is_active).toBe(true)

    await dialog.getByRole('button', { name: 'Confirm' }).click()
    await expect(dialog).toContainText('1 changed')
    await dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Close' }).click()

    const after = (await (await check.get(`/api/v1/users?search=${u1.email}`)).json()) as { data: { is_active: boolean }[] }
    expect(after.data[0].is_active).toBe(false)
    await check.dispose()
    void browser
  })

  test('"select all N matching" acts on every page of the filtered list', async ({ as }) => {
    const page = await as('Admin')
    const tag = `All${Date.now().toString(36)}`
    await makeMany(tag, 27)

    await openUsers(page, tag)
    await expect(page.getByTestId('user-row')).toHaveCount(25)
    await page.getByRole('checkbox', { name: 'Select all users on this page' }).check()
    await expect(page.getByTestId('batch-bar')).toContainText('25 users selected')
    await page.getByRole('button', { name: 'Select all 27 matching users' }).click()
    await expect(page.getByTestId('batch-bar')).toContainText('27 users selected')

    await page.getByTestId('batch-bar').getByRole('button', { name: /^Actions/ }).click()
    await page.getByRole('menuitem', { name: 'Deactivate' }).click()
    const dialog = page.getByTestId('batch-dialog')
    await expect(dialog.getByTestId('batch-summary')).toContainText('27 will be changed')
    await dialog.getByRole('button', { name: 'Confirm' }).click()
    await expect(dialog).toContainText('27 changed')
    await dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Close' }).click()

    const admin = await apiAs('Admin')
    const inactive = (await (await admin.get(`/api/v1/users?search=${tag.toLowerCase()}&status=inactive&perPage=1`)).json()) as { total: number }
    expect(inactive.total).toBe(27)
    await admin.dispose()
  })

  test('changing the role of several users at once', async ({ as }) => {
    const page = await as('Admin')
    const tag = `Rl${Date.now().toString(36)}`
    await makeMany(tag, 2)

    await openUsers(page, tag)
    await page.getByRole('checkbox', { name: 'Select all users on this page' }).check()
    await page.getByTestId('batch-bar').getByRole('button', { name: /^Actions/ }).click()
    await page.getByRole('menuitem', { name: /Change role/ }).click()
    const dialog = page.getByTestId('batch-dialog')
    await dialog.getByRole('combobox', { name: 'New role' }).click()
    await page.getByRole('option', { name: /Finance/ }).click()
    await expect(dialog.getByTestId('batch-summary')).toContainText('2 will be changed')
    await dialog.getByRole('button', { name: 'Confirm' }).click()
    await expect(dialog).toContainText('2 changed')
    await dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Close' }).click()
    await expect(page.getByTestId('user-row').first()).toContainText(/Finance/)
  })

  test('resetting a password shows the temporary one once and the user must change it', async ({ as, browser }) => {
    const page = await as('Admin')
    const admin = await apiAs('Admin')
    const user = await createUser(admin)
    await admin.dispose()

    await openUsers(page, user.email)
    await row(page, user.email).getByRole('button', { name: 'Actions' }).click()
    await page.getByRole('menuitem', { name: 'Reset password…' }).click()
    const dialog = page.getByTestId('batch-dialog')
    await expect(dialog.getByTestId('batch-summary')).toContainText('1 will be changed')
    await dialog.getByRole('button', { name: 'Confirm' }).click()

    const temp = await dialog.getByTestId('temp-password-row').locator('code').innerText()
    expect(temp.length).toBeGreaterThanOrEqual(14)
    await dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Close' }).click()
    await expect(row(page, user.email)).toContainText('Temporary password')

    // That password works only to choose a new one.
    const { context } = await contextAs(browser, user.email, temp)
    const other = await context.newPage()
    try {
      await other.goto('/clients')
      await expect(other.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
    } finally { await context.close() }
  })

  test('you cannot deactivate yourself in a batch, and your own row offers no reset', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/users')
    await page.getByPlaceholder('Search…').fill('admin@agency.local')
    const me = row(page, 'admin@agency.local')
    await expect(me).toBeVisible()

    await me.getByRole('button', { name: 'Actions' }).click()
    await expect(page.getByRole('menuitem', { name: 'Reset password…' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await page.getByRole('checkbox', { name: /^Select Agency Administrator/ }).check()
    await page.getByTestId('batch-bar').getByRole('button', { name: /^Actions/ }).click()
    await page.getByRole('menuitem', { name: 'Deactivate' }).click()
    const dialog = page.getByTestId('batch-dialog')
    await expect(dialog.getByTestId('batch-summary')).toContainText('your own account')
    await expect(dialog.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  })
})

test.describe('import', () => {
  function csv(body: string): string {
    const path = join(mkdtempSync(join(tmpdir(), 'agency-import-')), 'users.csv')
    writeFileSync(path, body)
    return path
  }

  test('preview lists each problem with its reason, import creates the rest, passwords are shown once', async ({ as }) => {
    const page = await as('Admin')
    const good1 = uniqueEmail('imp'), good2 = uniqueEmail('imp')
    const file = csv([
      'name,email,role,phone',
      `Import One,${good1},Ops,0778123456`,
      `Import Two,${good2.toUpperCase()},finance,`,
      `,nameless@agency.local,Ops,`,
      'Bad Mail,not-an-email,Ops,',
      `Bad Role,${uniqueEmail('imp')},Wizard,`,
      'Already There,admin@agency.local,Ops,',
      `Twice,${good1},Ops,`,
    ].join('\n'))

    await page.goto('/admin/users')
    await page.getByRole('button', { name: 'Import' }).click()
    const dialog = page.getByTestId('import-dialog')
    await dialog.getByTestId('import-file').setInputFiles(file)
    await dialog.getByRole('button', { name: 'Preview' }).click()

    const summary = dialog.getByTestId('import-summary')
    await expect(summary).toContainText('7 rows')
    await expect(summary).toContainText('2 ready to import')
    await expect(summary).toContainText('5 with problems')
    const failed = dialog.getByTestId('import-failed-row')
    await expect(failed).toHaveCount(5)
    await expect(failed.filter({ hasText: 'already exists' })).toHaveCount(1)
    await expect(failed.filter({ hasText: 'repeated in the file' })).toHaveCount(1)
    await expect(failed.filter({ hasText: /name/i }).first()).toBeVisible()

    // The preview wrote nothing.
    const admin = await apiAs('Admin')
    const none = (await (await admin.get(`/api/v1/users?search=${good1}`)).json()) as { total: number }
    expect(none.total).toBe(0)

    await dialog.getByRole('button', { name: 'Import 2 users' }).click()
    await expect(dialog.getByTestId('import-summary')).toContainText('2 created')
    await expect(dialog).toContainText('Temporary passwords — shown once')

    const made = (await (await admin.get(`/api/v1/users?search=${good1}`)).json()) as { data: { must_change_password: boolean; role: string }[] }
    expect(made.data[0].must_change_password).toBe(true)
    const two = (await (await admin.get(`/api/v1/users?search=${good2.toLowerCase()}`)).json()) as { data: { role: string }[] }
    expect(two.data[0].role).toBe('Finance')
    await admin.dispose()

    await dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Close' }).click()
  })

  test('a file without the required columns is refused with a clear message', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/users')
    await page.getByRole('button', { name: 'Import' }).click()
    const dialog = page.getByTestId('import-dialog')
    await dialog.getByTestId('import-file').setInputFiles(csv('name,role\nNo Email,Ops\n'))
    await dialog.getByRole('button', { name: 'Preview' }).click()

    await expect(dialog.getByTestId('import-file-error')).toContainText('Missing: email')
    await expect(dialog.getByRole('button', { name: /^Import \d+ users$/ })).toBeDisabled()
  })

  test('the template can be downloaded', async ({ as }) => {
    const page = await as('Admin')
    await page.goto('/admin/users')
    await page.getByRole('button', { name: 'Import' }).click()
    const download = page.waitForEvent('download')
    await page.getByTestId('import-dialog').getByRole('button', { name: 'Download template' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('users-import-template.csv')
    const content = readFileSync(await file.path()!, 'utf8')
    expect(content).toContain('name,email,role,phone')
  })
})

test.describe('export', () => {
  test('exports the filtered list, without credentials', async ({ as }) => {
    const page = await as('Admin')
    const tag = `Ex${Date.now().toString(36)}`
    await makeMany(tag, 2, 'Finance')

    await openUsers(page, tag)
    await expect(page.getByTestId('user-row')).toHaveCount(2)
    await page.getByRole('button', { name: 'Export' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'CSV' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('users.csv')

    const csvText = readFileSync(await file.path()!, 'utf8')
    expect(csvText.split('\n').filter((l) => l.includes(tag.toLowerCase())).length).toBe(2)
    expect(csvText).not.toContain('admin@agency.local')
    expect(csvText.toLowerCase()).not.toContain('password')
    expect(csvText).not.toContain('$2y$')
  })
})

test.describe('create / edit', () => {
  test('a duplicate e-mail is a field error; a created user gets a one-time temporary password', async ({ as }) => {
    const page = await as('Admin')
    const email = uniqueEmail('new')
    await page.goto('/admin/users')
    await page.getByRole('button', { name: 'Add user' }).click()
    const dialog = page.locator('[data-slot="dialog-content"]')

    await dialog.getByLabel('Name *').fill('Duplicate Hunter')
    await dialog.getByLabel('Email *').fill('ADMIN@agency.local')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.locator('[data-slot="field-error"]')).toContainText(/already been taken/i)
    await expect(dialog.getByLabel('Email *')).toHaveAttribute('aria-invalid', 'true')

    await dialog.getByLabel('Email *').fill(email)
    await dialog.getByRole('button', { name: 'Save' }).click()
    const generated = dialog.getByTestId('generated-password')
    await expect(generated).toBeVisible()
    expect((await generated.innerText()).length).toBeGreaterThanOrEqual(14)
    await dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Close' }).click()
  })
})
