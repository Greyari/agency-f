import { test, expect } from './support/test'
import { apiAs, contextAs, createUser, settle } from './support/api'

/** Active sessions: listed with device, address and place; ended one by one or all at once; a killed session dies. */

async function newUser() {
  const admin = await apiAs('Admin')
  const user = await createUser(admin)
  const password = await settle(user.email, user.temporaryPassword)
  return { admin, user, password }
}

test('a user sees their devices, ends one, and that device is signed out on its next move', async ({ browser }) => {
  const { admin, user, password } = await newUser()
  const laptop = await contextAs(browser, user.email, password)
  const phone = await contextAs(browser, user.email, password)
  const laptopPage = await laptop.context.newPage()
  const phonePage = await phone.context.newPage()

  try {
    await phonePage.goto('/dashboard')
    await expect(phonePage.locator('main h1').first()).toBeVisible()

    await laptopPage.goto('/account')
    await laptopPage.getByRole('tab', { name: 'Sessions' }).click()
    const rows = laptopPage.getByTestId('session-row')
    await expect(rows).toHaveCount(2)
    await expect(laptopPage.getByText('This device')).toHaveCount(1)
    await expect(rows.first()).toContainText('Internal network') // 127.0.0.1 → a private address: no lookup, no guess
    await expect(rows.first()).toContainText(/Chrome|Unknown/)

    // The current session offers no "End session"; the other one does.
    await expect(rows.filter({ hasText: 'This device' }).getByRole('button', { name: 'End session' })).toHaveCount(0)
    await rows.filter({ hasNotText: 'This device' }).getByRole('button', { name: 'End session' }).click()
    await expect(laptopPage.getByText('Session ended.')).toBeVisible()
    await expect(rows).toHaveCount(1)

    // The ended device is refused on its very next request and lands on the sign-in page.
    await phonePage.goto('/clients')
    await expect(phonePage).toHaveURL(/\/login$/)
  } finally {
    await laptop.context.close()
    await phone.context.close()
    await admin.dispose()
  }
})

test('"sign out all other devices" keeps only this one', async ({ browser }) => {
  const { admin, user, password } = await newUser()
  const keep = await contextAs(browser, user.email, password)
  const a = await contextAs(browser, user.email, password)
  const b = await contextAs(browser, user.email, password)
  const page = await keep.context.newPage()
  const aPage = await a.context.newPage()
  const bPage = await b.context.newPage()

  try {
    await page.goto('/account')
    await page.getByRole('tab', { name: 'Sessions' }).click()
    await expect(page.getByTestId('session-row')).toHaveCount(3)

    await page.getByRole('button', { name: 'Sign out all other devices' }).click()
    await expect(page.getByTestId('session-row')).toHaveCount(1)

    for (const other of [aPage, bPage]) {
      await other.goto('/dashboard')
      await expect(other).toHaveURL(/\/login$/)
    }
    await page.reload()
    await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible()
  } finally {
    await keep.context.close(); await a.context.close(); await b.context.close()
    await admin.dispose()
  }
})

test('an administrator sees and ends another user’s sessions from the Users screen', async ({ as, browser }) => {
  const { admin, user, password } = await newUser()
  const victim = await contextAs(browser, user.email, password)
  const victimPage = await victim.context.newPage()
  const page = await as('Admin')

  try {
    await victimPage.goto('/dashboard')
    await page.goto('/admin/users')
    await page.getByPlaceholder('Search…').fill(user.email)
    const row = page.getByTestId('user-row').filter({ hasText: user.email })
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: 'Actions' }).click()
    await page.getByRole('menuitem', { name: 'Sessions' }).click()

    const dialog = page.getByTestId('user-sessions-dialog')
    await expect(dialog.getByTestId('session-row')).toHaveCount(1)
    await dialog.getByRole('button', { name: 'End session' }).first().click()
    await expect(dialog.getByTestId('session-row')).toHaveCount(0)

    await victimPage.goto('/clients')
    await expect(victimPage).toHaveURL(/\/login$/)

    // It is on the administration trail.
    const events = await (await admin.get('/api/v1/audit/logs?scope=admin&event=session.revoked')).json() as { data: { description: string }[] }
    expect(events.data.some((e) => e.description.includes(user.email))).toBe(true)
  } finally {
    await victim.context.close()
    await admin.dispose()
  }
})
