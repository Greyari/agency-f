import { test, expect } from './support/test'
import { apiAs } from './support/api'
import {
  addItemViaApi, createJobOrder as makeJobOrder, modal, openEdit, openSheet, pickCatalogItem, rowOf, uniqueStamp,
} from './support/job-sheet'

/**
 * The job sheet (/job-orders/:id): Ops and PR add work, Finance prices it. A role sees and sends only the field
 * groups it holds (work: jobitems.create, price: jobitems.price), cost and fee are Finance's (costs.view), and a
 * receipt opens only for Finance or whoever uploaded it. The API answers 422 with camelCase keys.
 */

const stamp = uniqueStamp()
const FIXED_CODE = `E2E-${stamp}-JSF`
const PLUS_CODE = `E2E-${stamp}-JSC`
const FIXED_NAME = `E2E mooring ${stamp}`
const PLUS_NAME = `E2E disbursement ${stamp}`
const BARE_CODE = `E2E-${stamp}-JSB`
const BARE_NAME = `E2E unpriced ${stamp}`
const ADHOC_CODE = `E2E-${stamp}-JSA`
const ADHOC_NAME = `E2E ad hoc ${stamp}`

// 1x1 transparent PNG: small, and an accepted receipt type.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

let fixedId = ''
let plusId = ''
let bareId = ''
let categoryId = ''

test.beforeAll(async () => {
  // Finance maintains the catalog: a fixed-unit item with a general price, and a cost-plus item with a default fee of 15%.
  const finance = await apiAs('Finance')
  const categories = ((await (await finance.get('/api/v1/invoice-line-categories')).json()) as { data: { id: string }[] }).data
  categoryId = categories[0].id

  const fixed = await finance.post('/api/v1/service-items', {
    data: { categoryId, code: FIXED_CODE, name: FIXED_NAME, pricingType: 'fixed_unit', unit: 'per hour' },
  })
  expect(fixed.status()).toBe(201)
  fixedId = ((await fixed.json()) as { data: { id: string } }).data.id
  const price = await finance.post(`/api/v1/service-items/${fixedId}/prices`, { data: { currency: 'USD', unitPrice: '100', validFrom: '2020-01-01' } })
  expect(price.status()).toBe(201)

  const plus = await finance.post('/api/v1/service-items', {
    data: { categoryId, code: PLUS_CODE, name: PLUS_NAME, pricingType: 'cost_plus_percent', defaultFeePct: '15' },
  })
  expect(plus.status()).toBe(201)
  plusId = ((await plus.json()) as { data: { id: string } }).data.id

  // A fixed-unit item nobody has priced yet, and an ad-hoc one (always priced by typing the amount).
  const bare = await finance.post('/api/v1/service-items', { data: { categoryId, code: BARE_CODE, name: BARE_NAME, pricingType: 'fixed_unit' } })
  expect(bare.status()).toBe(201)
  bareId = ((await bare.json()) as { data: { id: string } }).data.id
  const adhoc = await finance.post('/api/v1/service-items', { data: { categoryId, code: ADHOC_CODE, name: ADHOC_NAME, pricingType: 'ad_hoc' } })
  expect(adhoc.status()).toBe(201)
  await finance.dispose()
})

const createJobOrder = (label: string, status: 'ongoing' | 'lost' = 'ongoing') => makeJobOrder(label, stamp, status)

test.describe('Ops adds work, the price comes from the catalog', () => {
  test('from the board to the detail page: a fixed-unit item with a general price computes its amount', async ({ as }) => {
    const jo = await createJobOrder('Fixed')
    const page = await as('Ops')

    // 1) the JO number on the board opens the detail page
    await page.goto('/job-orders?status=ongoing')
    await page.getByPlaceholder('Search…').fill(jo.vessel)
    await page.locator('tbody tr', { hasText: jo.vessel }).getByRole('link', { name: jo.jo_number }).click()
    await expect(page).toHaveURL(new RegExp(`/job-orders/${jo.id}$`))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(jo.vessel)
    await expect(page.getByRole('heading', { name: 'Job sheet' })).toBeVisible()
    await expect(page.getByText('No items on this job sheet yet.')).toBeVisible()

    // 2) add the item: the quote is read-only text, no price is asked for
    await page.getByRole('button', { name: 'Add item' }).click()
    const form = modal(page, /^Add item$/)
    await expect(form).toHaveAttribute('data-state', 'open')
    await expect(form.getByRole('button', { name: /Advanced/ })).toHaveCount(0) // Ops holds no price group
    await pickCatalogItem(page, form, FIXED_CODE)
    await expect(form.getByTestId('price-quote')).toHaveText('General price: USD 100.00 (per hour)')
    await expect(form.getByLabel('Description')).toHaveValue(FIXED_NAME)
    await form.getByLabel('Quantity').fill('2')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()

    // 3) the row: amount computed, badge, no cost column anywhere
    const row = rowOf(page, FIXED_NAME)
    await expect(row).toHaveCount(1)
    await expect(row).toContainText(FIXED_CODE)
    await expect(row).toContainText('200.00')
    await expect(row.getByText('General price')).toBeVisible()
    await expect(row).toContainText('Ready')
    await expect(page.getByRole('columnheader', { name: 'Cost', exact: true })).toHaveCount(0)
    await expect(page.getByRole('columnheader', { name: /^Fee/ })).toHaveCount(0)
    await expect(page.getByTestId('job-sheet-totals')).toContainText('USD 200.00')
    await expect(page.getByTestId('job-sheet-totals')).not.toContainText('Cost total')

    // 4) Ops edits the work: quantity only, no price section, and the amount follows
    const edit = await openEdit(page, row)
    await expect(edit.getByRole('heading', { name: 'Pricing' })).toHaveCount(0)
    await edit.getByLabel('Quantity').fill('3')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    await expect(row).toContainText('300.00')
    await expect(page.getByTestId('job-sheet-totals')).toContainText('USD 300.00')

    // and the API itself leaves cost and fee out for this role (absent, not null)
    const ops = await apiAs('Ops')
    const body = (await (await ops.get(`/api/v1/job-orders/${jo.id}/items`)).json()) as { data: Record<string, unknown>[]; meta: Record<string, unknown> }
    expect('cost' in body.data[0] || 'fee_pct' in body.data[0] || 'cost_total' in body.meta).toBe(false)
    await ops.dispose()
  })

  test('a cost-plus item waits for its cost; Finance enters it and the amount follows', async ({ as }) => {
    const jo = await createJobOrder('CostPlus')
    const ops = await as('Ops')
    await openSheet(ops, jo)

    await ops.getByRole('button', { name: 'Add item' }).click()
    const form = modal(ops, /^Add item$/)
    await pickCatalogItem(ops, form, PLUS_CODE)
    await expect(form.getByTestId('price-quote')).toContainText('Finance enters the cost')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()

    const opsRow = rowOf(ops, PLUS_NAME)
    await expect(opsRow).toContainText('Awaiting cost')
    await expect(ops.getByTestId('job-sheet-totals')).toContainText('1 item waiting for a price')

    // Finance: sees the fee, prices only (the work fields are not offered)
    const finance = await as('Finance')
    await openSheet(finance, jo)
    await expect(finance.getByRole('button', { name: 'Add item' })).toHaveCount(0) // jobitems.create is Ops/PR/Admin
    const row = rowOf(finance, PLUS_NAME)
    await expect(row).toContainText('15.00%')
    const edit = await openEdit(finance, row)
    await expect(edit.getByLabel('Description')).toHaveCount(0)
    await expect(edit.getByLabel('Quantity')).toHaveCount(0)
    await edit.getByLabel('Cost', { exact: true }).fill('100')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()

    await expect(row).toContainText('115.00') // 100 x (1 + 15%)
    await expect(row).toContainText('Ready')
    await expect(finance.getByTestId('job-sheet-totals')).toContainText('Billing total: USD 115.00')
    await expect(finance.getByTestId('job-sheet-totals')).toContainText('Cost total: USD 100.00')
    await expect(finance.getByTestId('job-sheet-totals')).not.toContainText('waiting for a price')
  })

  test('an item that is not in the catalog waits for Finance to enter the amount', async ({ as }) => {
    const jo = await createJobOrder('Free')
    const description = `E2E tug standby ${stamp}`
    const ops = await as('Ops')
    await openSheet(ops, jo)

    await ops.getByRole('button', { name: 'Add item' }).click()
    const form = modal(ops, /^Add item$/)
    await form.getByLabel('Description').fill(description)
    // description and category are both required without a catalog item
    await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
    await form.getByRole('combobox', { name: 'Category' }).click()
    await ops.getByRole('option').first().click()
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()

    await expect(rowOf(ops, description)).toContainText('Awaiting price')

    const finance = await as('Finance')
    await openSheet(finance, jo)
    const row = rowOf(finance, description)
    const edit = await openEdit(finance, row)
    await edit.getByLabel('Billing amount').fill('75')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()

    await expect(row).toContainText('75.00')
    await expect(row).toContainText('Ready')
    await expect(row.getByText('Manual', { exact: true })).toBeVisible()
  })
})

test.describe('Setting prices while adding (Advanced)', () => {
  test('Admin holds both groups: cost typed with a cost-plus item, a changed catalog price asks for a reason', async ({ as }) => {
    const jo = await createJobOrder('Admin')
    const admin = await as('Admin')
    await openSheet(admin, jo)

    // a cost-plus item with its cost typed right away: the amount is calculated at once
    await admin.getByRole('button', { name: 'Add item' }).click()
    let form = modal(admin, /^Add item$/)
    await pickCatalogItem(admin, form, PLUS_CODE)
    await expect(form.getByTestId('price-quote')).toContainText('fee 15.00%') // Admin sees costs, so the fee is quoted
    await expect(form.getByLabel('Cost', { exact: true })).toHaveCount(0) // behind Advanced
    await form.getByRole('button', { name: /Advanced/ }).click()
    await form.getByLabel('Cost', { exact: true }).fill('200')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    const plusRow = rowOf(admin, PLUS_NAME)
    await expect(plusRow).toContainText('230.00') // 200 x (1 + 15%)
    await expect(plusRow).toContainText('Ready')
    await expect(plusRow).toContainText('200.00')

    // a fixed-unit item priced above the catalog: the API asks for the reason on creation too
    await admin.getByRole('button', { name: 'Add item' }).click()
    form = modal(admin, /^Add item$/)
    await pickCatalogItem(admin, form, FIXED_CODE)
    await form.getByRole('button', { name: /Advanced/ }).click()
    await form.getByLabel('Unit price').fill('150')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveAttribute('data-state', 'open')
    await form.getByLabel('Reason for the change *').fill('Out-of-hours call')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    const fixedRow = rowOf(admin, FIXED_NAME)
    await expect(fixedRow).toContainText('150.00')
    await expect(fixedRow.getByText('Manual', { exact: true })).toBeVisible()
    await expect(admin.getByTestId('job-sheet-totals')).toContainText('Billing total: USD 380.00')
  })
})

test.describe('The Advanced section while adding', () => {
  test('a price typed under Advanced and then hidden again is not sent', async ({ as }) => {
    const jo = await createJobOrder('Hidden')
    const admin = await as('Admin')
    await openSheet(admin, jo)

    await admin.getByRole('button', { name: 'Add item' }).click()
    const form = modal(admin, /^Add item$/)
    await pickCatalogItem(admin, form, FIXED_CODE)
    await form.getByRole('button', { name: /Advanced/ }).click()
    await form.getByLabel('Unit price').fill('150')
    await form.getByRole('button', { name: /Advanced/ }).click() // collapse it again
    await expect(form.getByLabel('Unit price')).toHaveCount(0)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden() // no reason was asked: no price went out

    const row = rowOf(admin, FIXED_NAME)
    await expect(row).toContainText('100.00') // the catalog price, not the hidden 150
    await expect(row.getByText('General price')).toBeVisible()
    await expect(row.getByRole('button', { name: /Amount overridden/ })).toHaveCount(0)
  })

  test('a reason the API asked for is on screen, and hiding the price section cannot dead-end the form', async ({ as }) => {
    const jo = await createJobOrder('Reason')
    const admin = await as('Admin')
    await openSheet(admin, jo)

    await admin.getByRole('button', { name: 'Add item' }).click()
    const form = modal(admin, /^Add item$/)
    await pickCatalogItem(admin, form, FIXED_CODE)
    await form.getByRole('button', { name: /Advanced/ }).click()
    await form.getByLabel('Unit price').fill('150')
    await form.getByRole('button', { name: 'Save' }).click()

    // The reason box is a block of the form of its own, not a child of the section that Advanced opens and closes.
    const reason = form.getByLabel('Reason for the change *')
    await expect(reason).toBeVisible()
    await expect(form.getByTestId('reason-box')).toBeVisible()
    await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()

    // Collapse the prices: nothing price-related is sent any more, so no reason is needed and Save works again.
    await form.getByRole('button', { name: /Advanced/ }).click()
    await expect(form.getByTestId('reason-box')).toHaveCount(0)
    await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled()
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(rowOf(admin, FIXED_NAME)).toContainText('100.00')
  })
})

test.describe('Changing a price needs a reason', () => {
  test('Finance changes the unit price of a catalog-priced item: the reason is asked, the source becomes manual', async ({ as }) => {
    const jo = await createJobOrder('Override')
    await addItemViaApi('Ops', jo.id, { serviceItemId: fixedId, qty: '2' })
    const finance = await as('Finance')
    await openSheet(finance, jo)

    const row = rowOf(finance, FIXED_NAME)
    await expect(row.getByText('General price')).toBeVisible()
    const form = await openEdit(finance, row)
    await form.getByLabel('Unit price').fill('120')
    await form.getByRole('button', { name: 'Save' }).click()

    // The API refuses without a reason; the form stays open and asks for it, under the API's own message.
    await expect(form).toHaveAttribute('data-state', 'open')
    await expect(form.getByLabel('Reason for the change *')).toBeVisible()
    await expect(form.locator('[data-slot="field-error"]')).toHaveText('Give the reason for changing the price.')
    await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled() // a reason is required before sending again

    await form.getByLabel('Reason for the change *').fill('Client agreed a night-time premium')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()

    await expect(row).toContainText('240.00') // 2 x 120
    await expect(row.getByText('Manual', { exact: true })).toBeVisible()
    await expect(row.getByText('General price')).toHaveCount(0)

    // the reason is visible on the overridden amount
    const marker = row.getByRole('button', { name: /Amount overridden/ })
    await expect(marker).toHaveAttribute('aria-label', /Client agreed a night-time premium/)
    await marker.hover()
    await expect(finance.getByRole('tooltip')).toContainText('Client agreed a night-time premium')
  })

  test('a typed amount survives a quantity change and is calculated again when the switch is turned off', async ({ as }) => {
    const jo = await createJobOrder('Bill')
    await addItemViaApi('Ops', jo.id, { serviceItemId: fixedId })
    const finance = await as('Finance')
    await openSheet(finance, jo)

    const row = rowOf(finance, FIXED_NAME)
    let form = await openEdit(finance, row)
    await form.getByLabel('Bill a different amount').click()
    await form.getByLabel('Billing amount').fill('90')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByLabel('Reason for the change *')).toBeVisible()
    await form.getByLabel('Reason for the change *').fill('Goodwill')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(row).toContainText('90.00')
    await expect(row.getByRole('button', { name: /Amount overridden: Goodwill/ })).toBeVisible()

    // a typed amount is not recomputed when the quantity changes (Ops edits the work)
    const ops = await as('Ops')
    await openSheet(ops, jo)
    const opsEdit = await openEdit(ops, rowOf(ops, FIXED_NAME))
    await opsEdit.getByLabel('Quantity').fill('5')
    await opsEdit.getByRole('button', { name: 'Save' }).click()
    await expect(opsEdit).toBeHidden()
    await expect(rowOf(ops, FIXED_NAME)).toContainText('90.00')

    // the typed amount is shown as such, and switching it off calculates the amount again (billingAmount: null)
    await openSheet(finance, jo)
    form = await openEdit(finance, row)
    await expect(form.getByLabel('Billing amount')).toHaveValue('90.00')
    // the hint says what clearing the cost or the unit price does to a typed amount
    await expect(form).toContainText('Clearing the cost (cost plus) or the unit price (fixed per unit) also drops the typed amount.')
    await form.getByLabel('Bill a different amount').click()
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(row).toContainText('500.00') // 5 x 100
    await expect(row.getByRole('button', { name: /Amount overridden/ })).toHaveCount(0) // calculated again: nothing to explain
  })
})

test.describe('Other price behaviours', () => {
  test('a fixed-unit item nobody has priced: Finance enters the first price without giving a reason', async ({ as }) => {
    const jo = await createJobOrder('Bare')
    await addItemViaApi('Ops', jo.id, { serviceItemId: bareId, qty: '4' })
    const finance = await as('Finance')
    await openSheet(finance, jo)

    const row = rowOf(finance, BARE_NAME)
    await expect(row).toContainText('Awaiting price')
    const form = await openEdit(finance, row)
    await form.getByLabel('Unit price').fill('50')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden() // nothing was overridden, so no reason was asked
    await expect(row).toContainText('200.00') // 4 x 50
    await expect(row).toContainText('Ready')
    await expect(row.getByText('Manual', { exact: true })).toBeVisible()
    await expect(row.getByRole('button', { name: /Amount overridden/ })).toHaveCount(0)
  })

  test('changing the fee of a cost-plus item asks for a reason, and the amount follows the new fee', async ({ as }) => {
    const jo = await createJobOrder('Fee')
    await addItemViaApi('Ops', jo.id, { serviceItemId: plusId })
    const finance = await as('Finance')
    await openSheet(finance, jo)

    const row = rowOf(finance, PLUS_NAME)
    let form = await openEdit(finance, row)
    await form.getByLabel('Cost', { exact: true }).fill('100')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(row).toContainText('115.00')

    form = await openEdit(finance, row)
    await expect(form.getByLabel('Fee (%)')).toHaveValue('15.00')
    await form.getByLabel('Fee (%)').fill('20')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByLabel('Reason for the change *')).toBeVisible()
    await form.getByLabel('Reason for the change *').fill('Rush handling')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(row).toContainText('120.00') // 100 x (1 + 20%)
    await expect(row).toContainText('20.00%')
    await expect(row.getByText('Manual', { exact: true })).toBeVisible()
  })

  test('an ad-hoc catalog item is priced by typing the amount', async ({ as }) => {
    const jo = await createJobOrder('AdHoc')
    const ops = await as('Ops')
    await openSheet(ops, jo)
    await ops.getByRole('button', { name: 'Add item' }).click()
    const form = modal(ops, /^Add item$/)
    await pickCatalogItem(ops, form, ADHOC_CODE)
    await expect(form.getByTestId('price-quote')).toHaveText('Priced by Finance after the work.')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(rowOf(ops, ADHOC_NAME)).toContainText('Awaiting price')

    const finance = await as('Finance')
    await openSheet(finance, jo)
    const row = rowOf(finance, ADHOC_NAME)
    const edit = await openEdit(finance, row)
    // An ad-hoc item takes a cost like any other (profit per category sums the cost of every item); the amount is still typed.
    await expect(edit.getByLabel('Cost', { exact: true })).toBeVisible()
    await edit.getByLabel('Billing amount').fill('60')
    await edit.getByLabel('Cost', { exact: true }).fill('40')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    await expect(row).toContainText('60.00')
    await expect(row).toContainText('40.00') // the cost column
    await expect(row).toContainText('Ready')
    await expect(finance.getByTestId('job-sheet-totals')).toContainText('Cost total: USD 40.00')
  })

  test('a free-form item (not in the catalog) takes a cost too, and the API keeps it', async ({ as }) => {
    const jo = await createJobOrder('FreeCost')
    const description = `E2E crane hire ${stamp}`
    await addItemViaApi('Ops', jo.id, { description, categoryId })
    const finance = await as('Finance')
    await openSheet(finance, jo)
    const row = rowOf(finance, description)
    const edit = await openEdit(finance, row)
    await edit.getByLabel('Billing amount').fill('90')
    await edit.getByLabel('Cost', { exact: true }).fill('55.5')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    await expect(row).toContainText('90.00')
    await expect(row).toContainText('55.50')

    const api = await apiAs('Finance')
    const body = (await (await api.get(`/api/v1/job-orders/${jo.id}/items`)).json()) as { data: { cost: string }[] }
    expect(body.data[0].cost).toBe('55.50')
    await api.dispose()
  })
})

test.describe('Receipts', () => {
  test('PR uploads a receipt and can open it; Finance can; another Ops account cannot', async ({ as }) => {
    const jo = await createJobOrder('Receipt')
    const description = `E2E launch hire ${stamp}`
    const pr = await as('PR')
    await openSheet(pr, jo)

    await pr.getByRole('button', { name: 'Add item' }).click()
    const form = modal(pr, /^Add item$/)
    await form.getByLabel('Description').fill(description)
    await form.getByRole('combobox', { name: 'Category' }).click()
    await pr.getByRole('option').first().click()
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()

    // upload through the Files dialog
    const row = rowOf(pr, description)
    await row.getByRole('button', { name: /^Files of / }).click()
    const files = modal(pr, /^Files$/)
    await expect(files).toContainText('No files yet.')
    await files.locator('input[type="file"]').setInputFiles({ name: 'launch-receipt.png', mimeType: 'image/png', buffer: PNG })
    await expect(files).toContainText('launch-receipt.png')
    await files.getByRole('button', { name: 'Close' }).first().click()
    await expect(row.getByRole('button', { name: /^Files of / })).toContainText('1')

    // the uploader opens it: a signed link the API streams, in a new tab
    await row.getByRole('button', { name: /^Files of / }).click()
    const popup = pr.waitForEvent('popup')
    await files.getByRole('button', { name: 'Open launch-receipt.png' }).click()
    const tab = await popup
    await tab.waitForLoadState()
    expect(tab.url()).toMatch(/\/job-order-item-attachments\/[0-9a-f-]+\/file\?.*signature=/)
    expect((await tab.request.get(tab.url())).status()).toBe(200)
    await tab.close()
    await files.getByRole('button', { name: 'Close' }).first().click()

    // Finance sees costs, so a receipt opens for it
    const finance = await as('Finance')
    await openSheet(finance, jo)
    await rowOf(finance, description).getByRole('button', { name: /^Files of / }).click()
    const financeFiles = modal(finance, /^Files$/)
    const financePopup = finance.waitForEvent('popup')
    await financeFiles.getByRole('button', { name: 'Open launch-receipt.png' }).click()
    await (await financePopup).close()
    await financeFiles.getByRole('button', { name: 'Close' }).first().click()

    // Ops did not upload it and sees no costs: the list names the file, opening it is refused with an explanation
    const ops = await as('Ops')
    await openSheet(ops, jo)
    await rowOf(ops, description).getByRole('button', { name: /^Files of / }).click()
    const opsFiles = modal(ops, /^Files$/)
    await expect(opsFiles).toContainText('launch-receipt.png')
    // The list says in advance that it would be refused: there is no button to click, and the row says why.
    await expect(opsFiles.getByRole('button', { name: 'Open launch-receipt.png' })).toHaveCount(0)
    await expect(opsFiles.getByTestId('no-download')).toHaveText('Only a role that can see costs, or the person who uploaded the file, can open it.')
    await expect(opsFiles.getByTestId('no-download')).not.toContainText('Only Finance')
    await opsFiles.getByRole('button', { name: 'Close' }).first().click()

    // The flag comes from the API, per caller: the uploader may, the other Ops account may not.
    const prApi = await apiAs('PR')
    const list = (await (await prApi.get(`/api/v1/job-orders/${jo.id}/items`)).json()) as { data: { attachments: { can_download: boolean }[] }[] }
    expect(list.data[0].attachments[0].can_download).toBe(true)
    await prApi.dispose()
    const opsApi = await apiAs('Ops')
    const opsList = (await (await opsApi.get(`/api/v1/job-orders/${jo.id}/items`)).json()) as { data: { attachments: { can_download: boolean }[] }[] }
    expect(opsList.data[0].attachments[0].can_download).toBe(false)
    await opsApi.dispose()
  })

  test('a refusal that gets past the flag (rights changed in between) is still explained, not a silent failure', async ({ as }) => {
    const jo = await createJobOrder('Fallback')
    const description = `E2E fallback ${stamp}`
    const pr = await as('PR')
    const item = await addItemViaApi('PR', jo.id, { description, categoryId })
    const api = await apiAs('PR')
    const upload = await api.post(`/api/v1/job-order-items/${item.id}/attachments`, {
      multipart: { file: { name: 'fallback.png', mimeType: 'image/png', buffer: PNG } },
    })
    expect(upload.status()).toBe(201)
    await api.dispose()

    await openSheet(pr, jo)
    await rowOf(pr, description).getByRole('button', { name: /^Files of / }).click()
    const files = modal(pr, /^Files$/)
    // The button is offered (PR uploaded it); the download call is answered 403 as if the rights had just changed.
    const route = /\/job-order-item-attachments\/[0-9a-f-]+\/download$/
    await pr.route(route, (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"Forbidden"}' }))
    await files.getByRole('button', { name: 'Open fallback.png' }).click()
    await expect(pr.getByText('Only a role that can see costs, or the person who uploaded the file, can open it.')).toBeVisible()
    await pr.unroute(route)
  })
})

test.describe('A job order with items', () => {
  test('its currency is locked and it cannot be deleted', async ({ as }) => {
    const jo = await createJobOrder('Locked')
    await addItemViaApi('Ops', jo.id, { description: `E2E lock ${stamp}`, categoryId })
    const admin = await as('Admin')

    await admin.goto('/job-orders?status=ongoing')
    await admin.getByPlaceholder('Search…').fill(jo.vessel)
    const boardRow = admin.locator('tbody tr', { hasText: jo.vessel })
    await boardRow.getByRole('button', { name: /details/i }).click()

    // the detail dialog links to the job sheet
    await expect(admin.getByRole('link', { name: 'Job sheet' })).toHaveAttribute('href', `/job-orders/${jo.id}`)

    // Edit: the currency select is disabled, with the reason
    await admin.getByRole('button', { name: 'Edit' }).click()
    const edit = modal(admin, /^Edit job order$/)
    await expect(edit.getByRole('combobox', { name: 'Currency' })).toBeDisabled()
    await expect(edit).toContainText('The currency is fixed once the job order has job sheet items')
    await edit.getByRole('button', { name: 'Cancel' }).click()

    // Delete: the API refuses and says why
    await boardRow.getByRole('button', { name: /details/i }).click()
    await admin.getByRole('button', { name: 'Delete' }).click()
    await admin.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
    await expect(admin.getByText('This job order has job sheet items; it cannot be deleted.')).toBeVisible()
  })

  test('a lost job order takes no new items', async ({ as }) => {
    const jo = await createJobOrder('Lost', 'lost')
    const ops = await as('Ops')
    await openSheet(ops, jo)
    await expect(ops.getByRole('heading', { name: 'Job sheet' })).toBeVisible()
    await expect(ops.getByRole('button', { name: 'Add item' })).toHaveCount(0)
  })
})

test.describe('States', () => {
  test('a failed items request shows an error with Retry, not the empty state', async ({ as }) => {
    const jo = await createJobOrder('Error')
    await addItemViaApi('Ops', jo.id, { description: `E2E retry ${stamp}`, categoryId })
    const page = await as('Admin')
    const route = new RegExp(`/api/v1/job-orders/${jo.id}/items$`)
    await page.route(route, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }))
    await page.goto(`/job-orders/${jo.id}`)

    const error = page.locator('[data-slot="query-error"]')
    await expect(error).toBeVisible()
    await expect(page.getByText('No items on this job sheet yet.')).toHaveCount(0)

    await page.unroute(route)
    await error.getByRole('button', { name: 'Retry' }).click()
    await expect(rowOf(page, `E2E retry ${stamp}`)).toHaveCount(1)
    await expect(page.locator('[data-slot="query-error"]')).toHaveCount(0)
  })

  test('a malformed or unknown id shows the not-found page', async ({ as }) => {
    const page = await as('Ops')
    await page.goto('/job-orders/not-an-id')
    await expect(page.getByTestId('not-found-page')).toBeVisible()
    await page.goto('/job-orders/0199aaaa-0000-7000-8000-00000000dead')
    await expect(page.getByTestId('not-found-page')).toBeVisible()
  })
})
