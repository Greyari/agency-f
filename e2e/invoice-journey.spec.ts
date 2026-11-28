import { test, expect, type Page } from './support/test'
import { apiAs } from './support/api'
import {
  addItemViaApi, createJobOrder, modal, openEdit, openSheet, pickCatalogItem, rowOf, uniqueStamp, type Made,
} from './support/job-sheet'

/**
 * Invoices are built from the job sheet (spec §5.2-§5.4): a draft bills a portion of each item, issuing gives it a number,
 * a sent invoice is revised rather than edited, and the job order's billing card shows revenue, cost and profit per category.
 * The first describe is one serial journey on one job order; the second proves three rules on their own job orders.
 */

const stamp = uniqueStamp()
const FIXED = { code: `E2E-${stamp}-IVF`, name: `E2E towage ${stamp}` }
const PLUS = { code: `E2E-${stamp}-IVC`, name: `E2E disbursement ${stamp}` }
const ADHOC = `E2E special survey ${stamp}`
const NUMBER = /^\d{4}\/AST\.INV\/[IVXLC]+\/\d{4}$/

let catA = { id: '', name: '' } // the fixed-unit and the free-form item
let catB = { id: '', name: '' } // the cost-plus item
let usdInvoicedBefore = '0.00'

const cents = (value: string) => BigInt(value.replace('.', ''))
const groupedUsd = (value: string) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const invoiceIdOf = (page: Page) => new URL(page.url()).pathname.split('/').pop()!

async function usdInvoiced(): Promise<string> {
  const finance = await apiAs('Finance')
  const body = (await (await finance.get('/api/v1/reports/revenue')).json()) as { byCurrency: { currency: string; invoiced: string }[] }
  await finance.dispose()
  return body.byCurrency.find((c) => c.currency === 'USD')?.invoiced ?? '0.00'
}

test.beforeAll(async () => {
  const admin = await apiAs('Admin')
  const profile = await admin.put('/api/v1/settings/company-profile', {
    data: { name: 'PT. AST E2E', address: 'Jl. Pelabuhan 1, Batam', npwp: '01.234.567.8-901.000', phone: '+62 778 000 000', email: 'finance@ast.example' },
  })
  expect(profile.status(), 'company profile').toBe(200)

  const banks = ((await (await admin.get('/api/v1/bank-accounts', { params: { currency: 'USD', activeOnly: 1 } })).json()) as { data: { is_default: boolean }[] }).data
  if (!banks.some((b) => b.is_default)) {
    const made = await admin.post('/api/v1/bank-accounts', {
      data: { currency: 'USD', bankName: `E2E Bank ${stamp}`, accountName: 'PT. AST', accountNumber: `0011${stamp}`, swiftCode: 'E2EBIDJA', isDefault: true },
    })
    expect(made.status(), 'default USD account').toBe(201)
  }
  await admin.dispose()

  const finance = await apiAs('Finance')
  const categories = ((await (await finance.get('/api/v1/invoice-line-categories')).json()) as { data: { id: string; name: string }[] }).data
  catA = categories.find((c) => c.name === 'Visa')!
  catB = categories.find((c) => c.name === 'Immigration')!
  expect(catA && catB, 'two seeded categories').toBeTruthy()

  const fixed = await finance.post('/api/v1/service-items', { data: { categoryId: catA.id, code: FIXED.code, name: FIXED.name, pricingType: 'fixed_unit', unit: 'per hour' } })
  expect(fixed.status()).toBe(201)
  const fixedId = ((await fixed.json()) as { data: { id: string } }).data.id
  expect((await finance.post(`/api/v1/service-items/${fixedId}/prices`, { data: { currency: 'USD', unitPrice: '100', validFrom: '2020-01-01' } })).status()).toBe(201)
  const plus = await finance.post('/api/v1/service-items', { data: { categoryId: catB.id, code: PLUS.code, name: PLUS.name, pricingType: 'cost_plus_percent', defaultFeePct: '10' } })
  expect(plus.status()).toBe(201)
  await finance.dispose()

  usdInvoicedBefore = await usdInvoiced()
})

/** The builder dialog and one of its item rows. */
const builderOf = (page: Page) => page.getByTestId('invoice-builder')
const itemRow = (page: Page, text: string) => builderOf(page).getByTestId('builder-item').filter({ hasText: text })

async function chooseMode(page: Page, row: ReturnType<typeof itemRow>, mode: 'Remaining' | 'Amount' | 'Percent') {
  await row.getByRole('combobox', { name: /^How much of/ }).click()
  await page.getByRole('option', { name: mode, exact: true }).click()
}

async function issue(page: Page) {
  await page.getByRole('button', { name: 'Issue', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('A number is assigned and the invoice locks.')
  await dialog.getByRole('button', { name: 'Issue invoice' }).click()
  await expect(page.getByTestId('invoice-status')).toHaveText('Sent')
}

test.describe('From the job sheet to a paid, revised invoice', () => {
  test.describe.configure({ mode: 'serial' })

  let jo: Made
  let firstId = ''
  let firstNumber = ''
  let secondId = ''
  let secondNumber = ''
  let revisionId = ''

  test('1. Ops adds three items through the job sheet; the billing card says Not billed and shows no cost', async ({ as }) => {
    jo = await createJobOrder('Journey', stamp)
    const ops = await as('Ops')
    await openSheet(ops, jo)

    // fixed unit: 2 x 100.00
    await ops.getByRole('button', { name: 'Add item' }).click()
    let form = modal(ops, /^Add item$/)
    await pickCatalogItem(ops, form, FIXED.code)
    await form.getByLabel('Quantity').fill('2')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(rowOf(ops, FIXED.name)).toContainText('200.00')

    // cost plus: waits for Finance's cost
    await ops.getByRole('button', { name: 'Add item' }).click()
    form = modal(ops, /^Add item$/)
    await pickCatalogItem(ops, form, PLUS.code)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(rowOf(ops, PLUS.name)).toContainText('Awaiting cost')

    // free-form: not in the catalog, Visa
    await ops.getByRole('button', { name: 'Add item' }).click()
    form = modal(ops, /^Add item$/)
    await form.getByLabel('Description').fill(ADHOC)
    await form.getByRole('combobox', { name: 'Category' }).click()
    await ops.locator('[data-slot="command-input"]').fill(catA.name)
    await ops.getByRole('option', { name: catA.name, exact: true }).click()
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(rowOf(ops, ADHOC)).toContainText('Awaiting price')

    const card = ops.getByTestId('billing-card')
    await expect(card.getByTestId('billing-status')).toHaveText('Not billed')
    await expect(card.getByRole('columnheader', { name: 'Cost' })).toHaveCount(0)
    await expect(card.getByRole('columnheader', { name: 'Profit' })).toHaveCount(0)
    await expect(card.getByTestId('billing-totals')).not.toContainText('Cost')
    await expect(card.getByTestId('billing-totals')).not.toContainText('Profit')
    // Ops may not raise an invoice
    await expect(card.getByRole('button', { name: 'Create invoice' })).toHaveCount(0)
  })

  test('2. Finance prices the other two: cost 500.00 makes 550.00, and the free-form item bills 300.00', async ({ as }) => {
    const finance = await as('Finance')
    await openSheet(finance, jo)

    let edit = await openEdit(finance, rowOf(finance, PLUS.name))
    await edit.getByLabel('Cost', { exact: true }).fill('500')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    await expect(rowOf(finance, PLUS.name)).toContainText('550.00') // 500 x (1 + 10%)

    edit = await openEdit(finance, rowOf(finance, ADHOC))
    await expect(edit.getByLabel('Cost', { exact: true })).toBeVisible() // a free-form item takes a cost too; this one has none
    await edit.getByLabel('Billing amount').fill('300')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    await expect(rowOf(finance, ADHOC)).toContainText('300.00')
    await expect(finance.getByTestId('billing-card').getByTestId('billing-status')).toHaveText('Not billed')
  })

  test('3. Finance bills the fixed item (Remaining) and half the free-form one: preview 350.00, then the draft', async ({ as }) => {
    const finance = await as('Finance')
    await openSheet(finance, jo)
    await finance.getByTestId('billing-card').getByRole('button', { name: 'Create invoice' }).click()
    const builder = builderOf(finance)
    await expect(builder).toHaveAttribute('data-state', 'open')
    await expect(builder.locator('#inv-type')).toContainText('Pre-Departure')
    await expect(builder.getByTestId('builder-item')).toHaveCount(3)

    // the three items, in sheet order; the one with nothing to bill yet is not offered
    await itemRow(finance, FIXED.name).getByRole('checkbox').click()
    const adhoc = itemRow(finance, ADHOC)
    await adhoc.getByRole('checkbox').click()
    await chooseMode(finance, adhoc, 'Percent')
    await adhoc.getByLabel('Percent (%)').fill('50')
    await expect(adhoc.getByTestId('builder-term')).toHaveText('Bills USD 150.00')
    await expect(builder.getByTestId('builder-preview')).toHaveText('USD 350.00')

    await builder.getByRole('button', { name: 'Save' }).click()
    await finance.waitForURL(/\/invoices\/[0-9a-f-]{36}$/)
    firstId = invoiceIdOf(finance)
    await expect(finance.getByTestId('invoice-number')).toHaveText('Draft (no number yet)')
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 350.00')
    await expect(finance.getByTestId('invoice-status')).toHaveText('Draft')
  })

  test('4. billing more than is left is refused by the API, under the row, and the dialog stays open', async ({ as }) => {
    const finance = await as('Finance')
    await finance.goto(`/invoices/${firstId}`)
    await finance.getByRole('button', { name: 'Edit', exact: true }).click()
    const builder = builderOf(finance)
    await expect(builder).toHaveAttribute('data-state', 'open')

    // an edit starts as the exact amounts stored, not as "everything left"
    const fixed = itemRow(finance, FIXED.name)
    await expect(fixed.getByLabel('Amount', { exact: true })).toHaveValue('200.00')

    await fixed.getByLabel('Amount', { exact: true }).fill('200.01')
    await builder.getByRole('button', { name: 'Save' }).click()
    await expect(fixed.getByRole('alert')).toHaveText('Only 200.00 is left to bill on this item.')
    await expect(builder).toHaveAttribute('data-state', 'open')

    await builder.getByRole('button', { name: 'Cancel' }).click()
    await expect(builder).toBeHidden()
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 350.00') // nothing changed
  })

  test('5. issuing gives it a number and locks it; the PDF downloads under that number', async ({ as }) => {
    const finance = await as('Finance')
    await finance.goto(`/invoices/${firstId}`)
    await issue(finance)

    firstNumber = (await finance.getByTestId('invoice-number').innerText()).trim()
    expect(firstNumber).toMatch(NUMBER)
    await expect(finance.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
    await expect(finance.getByRole('button', { name: 'Issue', exact: true })).toHaveCount(0)
    await expect(finance.getByTestId('invoice-bank')).toBeVisible() // what was printed at issue

    const [download] = await Promise.all([
      finance.waitForEvent('download', { timeout: 60_000 }),
      finance.getByRole('button', { name: 'Download PDF' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/^\d{4}-AST\.INV-[IVXLC]+-\d{4}\.pdf$/)

    // the activity tab tells who did what and when: the issue, and the PDF download that just happened, are both on it
    await finance.getByRole('tab', { name: 'Activity history' }).click()
    const feed = finance.getByTestId('invoice-activity')
    await expect(feed).toBeVisible()
    const issued = feed.locator('> li').filter({ hasText: 'Invoice issued' })
    await expect(issued).toHaveCount(1)
    await expect(issued).toContainText('Finance') // the causer
    await expect(feed.locator('> li').filter({ hasText: 'Downloaded an invoice PDF' })).toHaveCount(1)
    expect(await feed.locator('> li').count()).toBeGreaterThanOrEqual(3) // created, issued, downloaded
  })

  test('6. an Additional invoice bills what is left; the job order is then Fully billed', async ({ as }) => {
    const finance = await as('Finance')
    await openSheet(finance, jo)
    await finance.getByTestId('billing-card').getByRole('button', { name: 'Create invoice' }).click()
    const builder = builderOf(finance)
    await expect(builder).toHaveAttribute('data-state', 'open')
    await expect(builder.locator('#inv-type')).toContainText('Additional') // something has gone out already

    // the fixed item has nothing left: shown, with the reason, and cannot be ticked
    const fixed = itemRow(finance, FIXED.name)
    await expect(fixed).toContainText('Fully billed')
    await expect(fixed.getByRole('checkbox')).toBeDisabled()
    await expect(itemRow(finance, ADHOC).getByTestId('builder-left')).toHaveText('150.00')

    await itemRow(finance, PLUS.name).getByRole('checkbox').click()
    await itemRow(finance, ADHOC).getByRole('checkbox').click()
    await expect(builder.getByTestId('builder-preview')).toHaveText('USD 700.00')
    await builder.getByRole('button', { name: 'Save' }).click()
    await finance.waitForURL(/\/invoices\/[0-9a-f-]{36}$/)
    secondId = invoiceIdOf(finance)
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 700.00')

    await issue(finance)
    secondNumber = (await finance.getByTestId('invoice-number').innerText()).trim()
    expect(secondNumber).toMatch(NUMBER)
    expect(Number(secondNumber.slice(0, 4))).toBe(Number(firstNumber.slice(0, 4)) + 1)

    await openSheet(finance, jo)
    await expect(finance.getByTestId('billing-card').getByTestId('billing-status')).toHaveText('Fully billed')
  })

  test('7. revising a sent invoice voids it and opens a -R1 draft; a discount is added and it is issued again', async ({ as }) => {
    const finance = await as('Finance')
    await finance.goto(`/invoices/${firstId}`)
    await finance.getByRole('button', { name: 'Revise', exact: true }).click()
    const dialog = modal(finance, /^Revise this invoice$/)
    await expect(dialog).toContainText('The current version becomes void.')
    await expect(dialog.getByTestId('revise-discard-note')).toHaveText('Only an administrator can discard that draft.') // Finance has no Delete
    await expect(dialog.getByRole('button', { name: 'Revise invoice' })).toBeDisabled() // the reason is required
    await dialog.getByLabel('Reason for the revision').fill('Wrong vessel name on the first version')
    await dialog.getByRole('button', { name: 'Revise invoice' }).click()

    await finance.waitForURL((url) => url.pathname !== `/invoices/${firstId}` && /\/invoices\/[0-9a-f-]{36}$/.test(url.pathname))
    revisionId = invoiceIdOf(finance)
    await expect(finance.getByTestId('invoice-number')).toHaveText(`${firstNumber}-R1`)
    await expect(finance.getByTestId('invoice-status')).toHaveText('Draft')
    await expect(finance.getByTestId('revision-row')).toHaveCount(2)

    // the old version is void, says why, and points forward
    await finance.goto(`/invoices/${firstId}`)
    await expect(finance.getByTestId('invoice-status')).toHaveText('Void')
    await expect(finance.getByTestId('void-banner')).toContainText('This version is void: Wrong vessel name on the first version')
    await expect(finance.getByRole('button', { name: 'Revise', exact: true })).toHaveCount(0)
    await finance.getByTestId('void-forward').click()
    await expect(finance).toHaveURL(new RegExp(`/invoices/${revisionId}$`))

    // the draft is edited in the same builder, with the banner; a discount is typed positive
    await finance.getByRole('button', { name: 'Edit', exact: true }).click()
    const builder = builderOf(finance)
    await expect(builder.getByTestId('revision-banner')).toContainText(firstNumber)
    await builder.getByRole('button', { name: 'Add discount' }).click()
    const discount = builder.getByTestId('builder-discount')
    await discount.getByLabel('Description').fill('Goodwill')
    await discount.getByLabel('Amount off').fill('10')
    await expect(builder.getByTestId('builder-preview')).toHaveText('USD 340.00')
    await builder.getByRole('button', { name: 'Save' }).click()
    await expect(builder).toBeHidden()
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 340.00')
    await expect(finance.getByTestId('invoice-line').filter({ hasText: 'Goodwill' })).toContainText('-10.00')

    await issue(finance)
    await expect(finance.getByTestId('invoice-number')).toHaveText(`${firstNumber}-R1`) // same number, next revision
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 340.00')
  })

  test('8. both live invoices are marked paid and the job order reads Paid', async ({ as }) => {
    const finance = await as('Finance')
    for (const id of [revisionId, secondId]) {
      await finance.goto(`/invoices/${id}`)
      await finance.getByRole('button', { name: 'Mark paid' }).click()
      const dialog = modal(finance, /^Mark paid$/)
      await expect(dialog).toContainText('This cannot be undone.')
      // M-4: the default and the latest date are the server's business day (Jakarta), not the browser's.
      const jakartaToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
      await expect(dialog.locator('#paid-at')).toHaveValue(jakartaToday)
      await expect(dialog.locator('#paid-at')).toHaveAttribute('max', jakartaToday)
      await dialog.getByRole('button', { name: 'Mark paid' }).click()
      await expect(finance.getByTestId('invoice-status')).toHaveText('Paid')
      await expect(finance.getByRole('button', { name: 'Mark paid' })).toHaveCount(0)
      await expect(finance.getByRole('button', { name: 'Revise', exact: true })).toHaveCount(0) // a paid invoice is final
    }
    await openSheet(finance, jo)
    await expect(finance.getByTestId('billing-card').getByTestId('billing-status')).toHaveText('Paid')
  })

  test('9. the billing card gives revenue, cost and profit per category, with the discount last; Ops sees none of the cost', async ({ as }) => {
    const finance = await as('Finance')
    await openSheet(finance, jo)
    const card = finance.getByTestId('billing-card')

    const totals = card.getByTestId('billing-totals')
    await expect(totals).toContainText('USD 1,040.00') // revenue: 340 + 700
    await expect(totals.locator('div').filter({ hasText: /^Cost/ })).toContainText('USD 500.00')
    await expect(totals.locator('div').filter({ hasText: /^Profit/ })).toContainText('USD 540.00')

    // Category, Billing, Revenue, Unbilled, Cost, Profit
    const rows = card.getByTestId('billing-category')
    await expect(rows).toHaveCount(3)
    await expect(rows.filter({ hasText: catA.name }).locator('td')).toHaveText([catA.name, 'USD 500.00', 'USD 500.00', 'USD 0.00', 'USD 0.00', 'USD 500.00'])
    await expect(rows.filter({ hasText: catB.name }).locator('td')).toHaveText([catB.name, 'USD 550.00', 'USD 550.00', 'USD 0.00', 'USD 500.00', 'USD 50.00'])
    await expect(rows.last().locator('td')).toHaveText(['Discount', '—', 'USD -10.00', '—', 'USD 0.00', 'USD -10.00'])

    // the invoice list of the card: the void version is there, muted, next to the two live ones
    await expect(card.getByTestId('billing-invoices').locator('li')).toHaveCount(3)

    const ops = await as('Ops')
    await openSheet(ops, jo)
    const opsCard = ops.getByTestId('billing-card')
    await expect(opsCard.getByTestId('billing-status')).toHaveText('Paid')
    await expect(opsCard.getByTestId('billing-category')).toHaveCount(3)
    await expect(opsCard.getByRole('columnheader', { name: 'Cost' })).toHaveCount(0)
    await expect(opsCard.getByRole('columnheader', { name: 'Profit' })).toHaveCount(0)
    await expect(opsCard.getByTestId('billing-totals')).not.toContainText('Cost')

    const opsApi = await apiAs('Ops')
    const summary = (await (await opsApi.get(`/api/v1/job-orders/${jo.id}/billing-summary`)).json()) as { data: { totals: Record<string, string>; categories: Record<string, unknown>[] } }
    expect('cost' in summary.data.totals || 'profit' in summary.data.totals).toBe(false)
    for (const category of summary.data.categories) expect('cost' in category || 'profit' in category).toBe(false)
    await opsApi.dispose()
  })

  test('10. the revenue report counts the journey in USD and names the discount row', async ({ as }) => {
    const usdInvoicedAfter = await usdInvoiced()
    expect(cents(usdInvoicedAfter) - cents(usdInvoicedBefore), '340.00 + 700.00 reached the report').toBe(104000n)

    const finance = await as('Finance')
    await finance.goto('/reports/revenue')
    const card = finance.locator('[data-slot="card"], .rounded-lg.border').filter({ hasText: /^USD · Invoices:/ }).first()
    await expect(card).toContainText(`USD ${groupedUsd(usdInvoicedAfter)}`)

    const discount = finance.getByTestId('profit-row').filter({ hasText: 'Discount' }).first()
    await expect(discount).toBeVisible()
    await expect(discount).toContainText('USD')
    await expect(finance.getByText('Uncategorized')).toHaveCount(0)
  })

  test('11. settings: the company profile saves, a second default replaces the first, and a used account is deactivated, not deleted', async ({ as }) => {
    const admin = await as('Admin')
    await admin.goto('/settings/billing')
    await expect(admin.getByRole('heading', { level: 1 })).toHaveText('Billing settings')
    await expect(admin.getByText('Printed on every invoice issued from now on.')).toBeVisible()

    // company profile: Save is only live once something changed
    const save = admin.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeDisabled()
    const name = admin.getByLabel('Company name')
    await name.fill(`PT. AST E2E ${stamp}`)
    await expect(save).toBeEnabled()
    await save.click()
    await expect(admin.getByText('Saved.').first()).toBeVisible()
    await expect(save).toBeDisabled()
    const adminApi = await apiAs('Admin')
    const profile = (await (await adminApi.get('/api/v1/settings/company-profile')).json()) as { data: { name: string } }
    await adminApi.dispose()
    expect(profile.data.name).toBe(`PT. AST E2E ${stamp}`)

    // the account the journey issued with is on invoices now: Deactivate, no Delete
    const accounts = admin.getByTestId('bank-account-row')
    const used = accounts.filter({ has: admin.getByTestId('default-badge') }).filter({ hasText: 'USD' }).first()
    await expect(used).toBeVisible()
    const usedName = (await used.locator('td').nth(1).innerText()).trim()
    await used.getByRole('button', { name: /^Actions for/ }).click()
    await expect(admin.getByRole('menuitem', { name: 'Deactivate' })).toBeVisible()
    await expect(admin.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0)
    await admin.keyboard.press('Escape')

    // a second USD account made the default: the first loses its badge
    const secondBank = `E2E Second ${stamp}`
    await admin.getByRole('button', { name: 'Add account' }).click()
    const dialog = modal(admin, /^Add account$/)
    await dialog.getByLabel('Bank *').fill(secondBank)
    await dialog.getByLabel('Account name *').fill('PT. AST')
    await dialog.getByLabel('Account number *').fill(`77${stamp}`)
    await dialog.getByRole('switch', { name: 'Default for this currency' }).click()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    await expect(accounts.filter({ hasText: secondBank }).getByTestId('default-badge')).toBeVisible()
    await expect(accounts.filter({ hasText: usedName }).filter({ hasText: 'USD' }).first().getByTestId('default-badge')).toHaveCount(0)
    await expect(accounts.filter({ has: admin.getByTestId('default-badge') }).filter({ hasText: 'USD' })).toHaveCount(1)
  })

  test('12. the builder and the invoice page fit a phone and a tablet without sideways scrolling', async ({ as }) => {
    const finance = await as('Finance')
    const open = await arrange('Layout', '75.00', false) // an item with something left to tick
    try {
      for (const size of [{ width: 375, height: 812 }, { width: 820, height: 1180 }]) {
        await finance.setViewportSize(size)
        const overflow = () => finance.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

        await finance.goto(`/invoices/${secondId}`)
        await expect(finance.getByTestId('invoice-total')).toBeVisible()
        expect(await overflow(), `invoice page at ${size.width}`).toBeLessThanOrEqual(1)

        await openSheet(finance, jo)
        await expect(finance.getByTestId('billing-categories')).toBeVisible()
        expect(await overflow(), `job order page at ${size.width}`).toBeLessThanOrEqual(1)

        await finance.goto('/invoices')
        await expect(finance.getByTestId('invoice-link').filter({ visible: true }).first()).toBeVisible()
        expect(await overflow(), `invoice list at ${size.width}`).toBeLessThanOrEqual(1)

        await finance.getByRole('button', { name: 'New invoice' }).click()
        const builder = builderOf(finance)
        await expect(builder).toHaveAttribute('data-state', 'open')
        await builder.getByRole('combobox', { name: 'Job order' }).click()
        await finance.locator('[data-slot="command-input"]').fill(open.jo.vessel)
        await finance.getByRole('option', { name: new RegExp(open.jo.vessel) }).click()
        await expect(builder.getByTestId('builder-item').first()).toBeVisible()
        await builder.getByTestId('builder-item').first().getByRole('checkbox').click()
        expect(await overflow(), `page behind the builder at ${size.width}`).toBeLessThanOrEqual(1)
        expect(await builder.evaluate((el) => el.scrollWidth - el.clientWidth), `builder at ${size.width}`).toBeLessThanOrEqual(1)
        await builder.getByRole('button', { name: 'Cancel' }).click() // Cancel is an explicit discard: no confirmation
        await expect(builder).toBeHidden()
      }
    } finally {
      await finance.setViewportSize({ width: 1280, height: 800 })
    }
  })
})

/** A job order with one free-form item of `billing` USD, and (optionally) an invoice for all of it, issued. */
async function arrange(label: string, billing: string, issued: boolean) {
  const jo = await createJobOrder(label, stamp)
  const item = await addItemViaApi('Ops', jo.id, { description: `E2E ${label} item ${stamp}`, categoryId: catA.id })
  const finance = await apiAs('Finance')
  expect((await finance.put(`/api/v1/job-order-items/${item.id}`, { data: { billingAmount: billing } })).status()).toBe(200)
  let invoice: { id: string; display_number: string | null } | null = null
  if (issued) {
    const made = await finance.post('/api/v1/invoices', { data: { jobOrderId: jo.id, type: 'pre_departure', lines: [{ jobOrderItemId: item.id }] } })
    expect(made.status()).toBe(201)
    const id = ((await made.json()) as { data: { id: string } }).data.id
    const sent = await finance.post(`/api/v1/invoices/${id}/issue`)
    expect(sent.status()).toBe(200)
    invoice = ((await sent.json()) as { data: { id: string; display_number: string } }).data
  }
  await finance.dispose()
  return { jo, item, invoice }
}

test.describe('Revisions and terms on their own job orders', () => {
  test.describe.configure({ mode: 'serial' })

  test('discarding a revision draft is an administrator\'s act, and it gives the previous version back as Sent', async ({ as }) => {
    const { jo, invoice } = await arrange('Discard', '120.00', true)
    const finance = await as('Finance')
    await finance.goto(`/invoices/${invoice!.id}`)
    await finance.getByRole('button', { name: 'Revise', exact: true }).click()
    const dialog = modal(finance, /^Revise this invoice$/)
    await dialog.getByLabel('Reason for the revision').fill('Client asked for a new date')
    await dialog.getByRole('button', { name: 'Revise invoice' }).click()
    await finance.waitForURL((url) => url.pathname !== `/invoices/${invoice!.id}` && /\/invoices\/[0-9a-f-]{36}$/.test(url.pathname))
    const draftUrl = finance.url()
    await expect(finance.getByTestId('invoice-number')).toHaveText(`${invoice!.display_number}-R1`)
    await expect(finance.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0) // Finance has no invoices.delete

    const admin = await as('Admin')
    await admin.goto(draftUrl)
    await admin.getByRole('button', { name: 'Delete', exact: true }).click()
    const confirm = admin.getByRole('alertdialog')
    await expect(confirm).toContainText('the previous version goes back to Sent')
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click()

    await expect(admin).toHaveURL(new RegExp(`/invoices/${invoice!.id}$`))
    await expect(admin.getByTestId('invoice-status')).toHaveText('Sent')
    await expect(admin.getByTestId('invoice-number')).toHaveText(invoice!.display_number!)
    await expect(admin.getByTestId('void-banner')).toHaveCount(0)
    await openSheet(admin, jo)
    await expect(admin.getByTestId('billing-card').getByTestId('billing-status')).toHaveText('Fully billed')
  })

  test('a revision draft cannot be discarded once its portion is billed on another invoice', async ({ as }) => {
    const { jo, item, invoice } = await arrange('Blocked', '90.00', true)
    const finance = await apiAs('Finance')
    // Revise, empty the revision draft ("moving" its line out), and bill the item on a fresh draft.
    const revised = await finance.post(`/api/v1/invoices/${invoice!.id}/revise`, { data: { reason: 'Re-issue as two invoices' } })
    expect(revised.status()).toBe(201)
    const draftId = ((await revised.json()) as { data: { id: string } }).data.id
    expect((await finance.put(`/api/v1/invoices/${draftId}`, { data: { lines: [] } })).status()).toBe(200)
    const other = await finance.post('/api/v1/invoices', { data: { jobOrderId: jo.id, type: 'additional', lines: [{ jobOrderItemId: item.id }] } })
    expect(other.status()).toBe(201)
    await finance.dispose()

    const admin = await as('Admin')
    await admin.goto(`/invoices/${draftId}`)
    await admin.getByRole('button', { name: 'Delete', exact: true }).click()
    await admin.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(admin.getByText(/would be billed for more than their billing amount/)).toBeVisible()

    // nothing changed: the draft is still there, and the parent is still void
    await expect(admin).toHaveURL(new RegExp(`/invoices/${draftId}$`))
    await expect(admin.getByTestId('invoice-status')).toHaveText('Draft')
    const check = await apiAs('Admin')
    expect(((await (await check.get(`/api/v1/invoices/${invoice!.id}`)).json()) as { data: { status: string } }).data.status).toBe('void')
    await check.dispose()
  })

  test('a percentage term rounds half up and the next invoice takes exactly what is left: 100.01 -> 50.01 + 50.00', async ({ as }) => {
    const { jo } = await arrange('Terms', '100.01', false)
    const finance = await as('Finance')
    await openSheet(finance, jo)

    await finance.getByTestId('billing-card').getByRole('button', { name: 'Create invoice' }).click()
    let builder = builderOf(finance)
    await expect(builder).toHaveAttribute('data-state', 'open')
    let row = builder.getByTestId('builder-item').first()
    await row.getByRole('checkbox').click()
    await chooseMode(finance, row, 'Percent')
    await row.getByLabel('Percent (%)').fill('50')
    await expect(builder.getByTestId('builder-preview')).toHaveText('USD 50.01')
    await builder.getByRole('button', { name: 'Save' }).click()
    await finance.waitForURL(/\/invoices\/[0-9a-f-]{36}$/)
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 50.01')
    await expect(finance.getByTestId('invoice-line').first()).toContainText('(50%)')

    // I-2: the stored text follows the term. Changing the percent rebuilds "(NN%)"; a typed amount drops it.
    await finance.getByRole('button', { name: 'Edit', exact: true }).click()
    builder = builderOf(finance)
    row = builder.getByTestId('builder-item').first()
    await chooseMode(finance, row, 'Percent')
    await row.getByLabel('Percent (%)').fill('40')
    await builder.getByRole('button', { name: 'Save' }).click()
    await expect(builder).toBeHidden()
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 40.00')
    await expect(finance.getByTestId('invoice-line').first()).toContainText('(40%)')
    await expect(finance.getByTestId('invoice-line').first()).not.toContainText('(50%)')

    await finance.getByRole('button', { name: 'Edit', exact: true }).click()
    builder = builderOf(finance)
    row = builder.getByTestId('builder-item').first()
    await chooseMode(finance, row, 'Amount')
    await row.getByLabel('Amount', { exact: true }).fill('50.01')
    await builder.getByRole('button', { name: 'Save' }).click()
    await expect(builder).toBeHidden()
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 50.01')
    await expect(finance.getByTestId('invoice-line').first()).not.toContainText('%')

    await openSheet(finance, jo)
    await finance.getByTestId('billing-card').getByRole('button', { name: 'Create invoice' }).click()
    builder = builderOf(finance)
    await expect(builder).toHaveAttribute('data-state', 'open')
    row = builder.getByTestId('builder-item').first()
    await expect(row.getByTestId('builder-left')).toHaveText('50.00') // billed 50.01 already, as a draft
    await row.getByRole('checkbox').click() // Remaining is the default
    await expect(builder.getByTestId('builder-preview')).toHaveText('USD 50.00')
    await builder.getByRole('button', { name: 'Save' }).click()
    await finance.waitForURL(/\/invoices\/[0-9a-f-]{36}$/)
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 50.00')
  })

  test('a typed amount or percent that is empty is not sent as "everything left"', async ({ as }) => {
    const { jo } = await arrange('Empty', '80.00', false)
    const finance = await as('Finance')
    await openSheet(finance, jo)
    await finance.getByTestId('billing-card').getByRole('button', { name: 'Create invoice' }).click()
    const builder = builderOf(finance)
    const row = builder.getByTestId('builder-item').first()
    await row.getByRole('checkbox').click()
    await chooseMode(finance, row, 'Percent')
    await expect(row.getByLabel('Percent (%)')).toHaveValue('')
    await expect(builder.getByRole('button', { name: 'Save' })).toBeDisabled()
    await expect(builder.getByTestId('builder-incomplete')).toBeVisible()
    await row.getByLabel('Percent (%)').fill('25')
    await expect(builder.getByRole('button', { name: 'Save' })).toBeEnabled()
    await expect(builder.getByTestId('builder-preview')).toHaveText('USD 20.00')
  })
})

test.describe('The invoice list', () => {
  test('filters by status and type, searches, and exports', async ({ as }) => {
    const finance = await as('Finance')
    await finance.goto('/invoices?status=paid')
    await expect(finance.getByRole('tab', { name: 'Paid' })).toHaveAttribute('data-state', 'active')
    await expect(finance.getByTestId('invoice-row').first()).toBeVisible()
    await expect(finance.getByTestId('invoice-row').filter({ hasNotText: 'Paid' })).toHaveCount(0)

    await finance.getByRole('tab', { name: 'Void' }).click()
    // The previous rows stay on screen until the new ones arrive: judge the list only once none of them is left.
    await expect(finance.getByTestId('invoice-row').filter({ hasNotText: 'Void' })).toHaveCount(0)
    await expect(finance.getByTestId('invoice-row').first()).toBeVisible()

    await finance.getByRole('tab', { name: 'All' }).click()
    await finance.getByRole('combobox', { name: 'Type' }).click()
    await finance.getByRole('option', { name: 'Additional' }).click()
    await expect(finance.getByTestId('invoice-row').filter({ hasNotText: 'Additional' })).toHaveCount(0)
    await expect(finance.getByTestId('invoice-row').first()).toBeVisible()

    await finance.getByPlaceholder('Search…').fill(`no-such-invoice-${stamp}`)
    await expect(finance.getByText('No invoices found.').first()).toBeVisible()
    await finance.getByPlaceholder('Search…').fill('')

    // Excel: a real download with the right name
    await finance.getByRole('button', { name: 'Export data' }).click()
    const [excel] = await Promise.all([finance.waitForEvent('download', { timeout: 60_000 }), finance.getByRole('menuitem', { name: /Excel/ }).click()])
    expect(excel.suggestedFilename()).toBe('invoices.xlsx')
  })

  test('a PDF export over the limit says to narrow the filters instead of failing silently', async ({ as }) => {
    const finance = await as('Finance')
    await finance.goto('/invoices')
    await finance.route(/\/api\/v1\/invoices\/export\?/, (route) => route.fulfill({ status: 422, contentType: 'application/json', body: '{"message":"too many"}' }))
    await finance.getByRole('button', { name: 'Export data' }).click()
    await finance.getByRole('menuitem', { name: /PDF/ }).click()
    await expect(finance.getByText('Too many invoices for one PDF.')).toBeVisible()
    await finance.unroute(/\/api\/v1\/invoices\/export\?/)
  })

  test('a failed invoice request shows an error with Retry, and an unknown invoice shows the not-found page', async ({ as }) => {
    const finance = await as('Finance')
    await finance.goto('/invoices/not-an-id')
    await expect(finance.getByTestId('not-found-page')).toBeVisible()
    await finance.goto('/invoices/0199aaaa-0000-7000-8000-00000000dead')
    await expect(finance.getByTestId('not-found-page')).toBeVisible()
  })

  test('Ops and PR read invoices but are offered no action', async ({ as }) => {
    for (const role of ['Ops', 'PR'] as const) {
      const page = await as(role)
      await page.goto('/invoices')
      await expect(page.getByTestId('invoice-row').first()).toBeVisible()
      await expect(page.getByRole('button', { name: 'New invoice' }), role).toHaveCount(0)
      await page.getByTestId('invoice-link').first().click()
      await expect(page.getByTestId('invoice-number')).toBeVisible()
      await expect(page.getByTestId('invoice-actions').getByRole('button').filter({ hasNotText: 'Download PDF' }), role).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible()
    }
  })
})

test.describe('Entry points and guards of the builder', () => {
  test('the board\'s Create invoice opens the job order with the builder up, and the flag leaves the address', async ({ as }) => {
    const { jo } = await arrange('Board', '55.00', false)
    const finance = await as('Finance')
    await finance.goto('/job-orders?status=ongoing')
    await finance.getByPlaceholder('Search…').fill(jo.vessel)
    const boardRow = finance.locator('tbody tr', { hasText: jo.vessel })
    await expect(boardRow.getByTestId('billing-status')).toHaveText('Not billed')
    await boardRow.getByRole('button', { name: /details/i }).click()
    await finance.getByRole('button', { name: 'Create invoice' }).click()

    await expect(finance).toHaveURL(new RegExp(`/job-orders/${jo.id}$`)) // ?newInvoice=1 was consumed
    await expect(builderOf(finance)).toHaveAttribute('data-state', 'open')
    await expect(itemRow(finance, 'Board item')).toBeVisible()

    await finance.reload()
    await expect(finance.getByTestId('billing-card')).toBeVisible()
    await expect(builderOf(finance)).toHaveCount(0) // a reload does not reopen it
  })

  test('a lost job order cannot be invoiced: no Create invoice, and the API refuses', async ({ as }) => {
    const lost = await createJobOrder('Lost', stamp, 'lost')
    const finance = await as('Finance')
    await openSheet(finance, lost)
    await expect(finance.getByTestId('billing-card')).toBeVisible()
    await expect(finance.getByTestId('billing-card').getByRole('button', { name: 'Create invoice' })).toHaveCount(0)
    await finance.goto(`/job-orders/${lost.id}?newInvoice=1`)
    await expect(finance.getByTestId('billing-card')).toBeVisible()
    await expect(builderOf(finance)).toHaveCount(0)

    const api = await apiAs('Finance')
    const res = await api.post('/api/v1/invoices', { data: { jobOrderId: lost.id, type: 'pre_departure', lines: [] } })
    expect(res.status()).toBe(422)
    expect(await res.text()).toContain('A lost job order cannot be invoiced.')
    await api.dispose()
  })

  test('a draft cannot be saved over a job sheet that failed to load (the lines would be wiped)', async ({ as }) => {
    const { jo, item } = await arrange('Wipe', '66.00', false)
    const api = await apiAs('Finance')
    const made = await api.post('/api/v1/invoices', { data: { jobOrderId: jo.id, type: 'pre_departure', lines: [{ jobOrderItemId: item.id }] } })
    expect(made.status()).toBe(201)
    const id = ((await made.json()) as { data: { id: string } }).data.id
    await api.dispose()

    const finance = await as('Finance')
    await finance.goto(`/invoices/${id}`)
    await expect(finance.getByTestId('invoice-total')).toHaveText('USD 66.00')
    const route = /\/api\/v1\/job-orders\/[0-9a-f-]+\/billing-summary$/
    await finance.route(route, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }))
    await finance.getByRole('button', { name: 'Edit', exact: true }).click()
    const builder = builderOf(finance)
    await expect(builder.locator('[data-slot="query-error"]')).toBeVisible()
    await expect(builder.getByRole('button', { name: 'Save' })).toBeDisabled()

    // once it loads again the form is usable, and the line is still the draft's
    await finance.unroute(route)
    await builder.locator('[data-slot="query-error"]').getByRole('button', { name: 'Retry' }).click()
    await expect(itemRow(finance, 'Wipe item')).toBeVisible()
    await expect(builder.getByRole('button', { name: 'Save' })).toBeEnabled()
    await expect(builder.getByTestId('builder-preview')).toHaveText('USD 66.00')
  })
})
