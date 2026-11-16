import { test, expect, type Page } from './support/test'
import { apiAs } from './support/api'

/**
 * The service catalog (/reference/service-items): Finance maintains items and their dated prices, every other role
 * reads them. The API answers 422 with camelCase keys; the overlap refusal must land under "Valid from".
 */

const OVERLAP = 'A price for this item, client and currency already covers part of this period.'

/** A modal by its title. Stacked modals share the data-slot, and Radix hides the lower one from getByRole. */
const modal = (page: Page, title: string | RegExp) =>
  page.locator('[data-slot="dialog-content"]').filter({ has: page.locator('[data-slot="dialog-title"]', { hasText: title }) })

const stamp = Date.now().toString(36).toUpperCase()
const created: string[] = []
const code = (suffix: string) => {
  const value = `E2E-${stamp}-${suffix}`
  created.push(value)
  return value
}

/** Picks the first category in the item form's plain Select. */
async function pickFirstCategory(page: Page, form: ReturnType<typeof modal>) {
  await form.locator('#item-category').click()
  await page.getByRole('option').first().click()
}

async function openCatalog(page: Page) {
  await page.goto('/reference/service-items')
  await expect(page.getByRole('heading', { name: 'Service catalog' })).toBeVisible()
}

/** Creates an item through the screen; returns once its row is listed. */
async function createItemInUi(page: Page, opts: { code: string; name: string; type?: 'Cost plus %'; fee?: string; unit?: string }) {
  await page.getByRole('button', { name: 'Add item' }).click()
  const form = modal(page, /^Add item$/)
  await expect(form).toHaveAttribute('data-state', 'open')
  await pickFirstCategory(page, form)
  await form.getByLabel('Code *').fill(opts.code.toLowerCase()) // the input upper-cases it
  await expect(form.getByLabel('Code *')).toHaveValue(opts.code)
  await form.getByLabel('Name *').fill(opts.name)
  if (opts.unit) await form.getByLabel('Unit').fill(opts.unit)
  if (opts.type) {
    await form.locator('#item-pricing-type').click()
    await page.getByRole('option', { name: opts.type }).click()
    await form.getByLabel('Default fee (%) *').fill(opts.fee ?? '10')
  }
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toBeHidden()
  await page.getByPlaceholder('Search…').fill(opts.code)
  await expect(page.locator('tbody tr', { hasText: opts.code })).toHaveCount(1)
}

test.afterAll(async () => {
  // Leave the isolated database as it was found: items go with their prices.
  const finance = await apiAs('Finance')
  for (const c of created) {
    const res = await finance.get('/api/v1/service-items', { params: { search: c } })
    const rows = ((await res.json()) as { data: { id: string }[] }).data
    for (const row of rows) await finance.delete(`/api/v1/service-items/${row.id}`)
  }
  await finance.dispose()
})

test.describe('Finance maintains the catalog', () => {
  test('a fixed-unit item: general price, overlap refused under Valid from, adjacent period saved', async ({ as }) => {
    const page = await as('Finance')
    const itemCode = code('FIX')
    await openCatalog(page)
    await createItemInUi(page, { code: itemCode, name: `E2E towage ${stamp}`, unit: 'per hour' })

    const row = page.locator('tbody tr', { hasText: itemCode })
    await expect(row).toContainText('Fixed per unit')
    await expect(row.getByRole('button', { name: `Prices of ${itemCode}` })).toHaveText('0')

    await row.getByRole('button', { name: `Prices of ${itemCode}` }).click()
    const list = modal(page, /^Prices · /)
    await expect(list).toContainText('No prices yet.')

    // 1) a general price for the first half of 2026
    await list.getByRole('button', { name: 'Add price' }).click()
    const form = modal(page, /^Add price$/)
    await form.getByLabel('Unit price *').fill('100')
    await form.getByLabel('Valid from *').fill('2026-01-01')
    await form.getByLabel('Valid to').fill('2026-06-30')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    const general = list.locator('tbody tr', { hasText: 'General price' })
    await expect(general).toHaveCount(1)
    await expect(general).toContainText('100.00')
    await expect(general).toContainText('01-01-2026')
    await expect(general).toContainText('30-06-2026')

    // 2) overlapping: refused, shown under Valid from, the form stays open
    await list.getByRole('button', { name: 'Add price' }).click()
    await form.getByLabel('Unit price *').fill('120')
    await form.getByLabel('Valid from *').fill('2026-03-01')
    await form.getByRole('button', { name: 'Save' }).click()
    const error = form.locator('[data-slot="field-error"]')
    await expect(error).toHaveText(OVERLAP)
    await expect(form.getByLabel('Valid from *')).toHaveAttribute('aria-invalid', 'true')
    await expect(form).toHaveAttribute('data-state', 'open')

    // 3) the next day after the first period is free
    await form.getByLabel('Valid from *').fill('2026-07-01')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    await expect(list.locator('tbody tr', { hasText: 'General price' })).toHaveCount(2)
    await expect(list.locator('tbody tr', { hasText: '120.00' })).toContainText('no end')

    // the list behind the dialog counts both prices
    await list.getByRole('button', { name: 'Close' }).first().click()
    await expect(row.getByRole('button', { name: `Prices of ${itemCode}` })).toHaveText('2')
  })

  test('a cost-plus item with a default fee and a client price', async ({ as }) => {
    const page = await as('Finance')
    const itemCode = code('CP')
    await openCatalog(page)
    await createItemInUi(page, { code: itemCode, name: `E2E disbursement ${stamp}`, type: 'Cost plus %', fee: '15' })

    const row = page.locator('tbody tr', { hasText: itemCode })
    await expect(row).toContainText('Cost plus %')
    await expect(row).toContainText('15.00%')

    await row.getByRole('button', { name: `Prices of ${itemCode}` }).click()
    const list = modal(page, /^Prices · /)
    await list.getByRole('button', { name: 'Add price' }).click()
    const form = modal(page, /^Add price$/)

    // a cost-plus item has a fee, not a unit price
    await expect(form.getByLabel('Unit price *')).toHaveCount(0)
    await form.getByRole('combobox', { name: 'Client' }).click()
    const option = page.getByRole('option').first()
    await expect(option).toBeVisible()
    const clientName = ((await option.innerText()).split('\n')[0] ?? '').trim()
    await option.click()
    await expect(form.getByRole('combobox', { name: 'Client' })).toContainText(clientName)

    await form.getByLabel('Fee (%)').fill('12.5')
    await form.getByLabel('Valid from *').fill('2026-02-01')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()

    const priced = list.locator('tbody tr', { hasText: clientName })
    await expect(priced).toHaveCount(1)
    await expect(priced).toContainText('12.50%')
    await expect(priced).toContainText('no end')
  })

  test('the type is locked once the item has prices, and the code never changes', async ({ as }) => {
    const finance = await apiAs('Finance')
    const itemCode = code('LOCK')
    const categories = ((await (await finance.get('/api/v1/invoice-line-categories')).json()) as { data: { id: string }[] }).data
    const made = await finance.post('/api/v1/service-items', {
      data: { categoryId: categories[0].id, code: itemCode, name: `E2E locked ${stamp}`, pricingType: 'fixed_unit' },
    })
    expect(made.status()).toBe(201)
    const item = ((await made.json()) as { data: { id: string } }).data
    const priced = await finance.post(`/api/v1/service-items/${item.id}/prices`, {
      data: { currency: 'USD', unitPrice: '5', validFrom: '2026-01-01' },
    })
    expect(priced.status()).toBe(201)
    await finance.dispose()

    const page = await as('Finance')
    await openCatalog(page)
    await page.getByPlaceholder('Search…').fill(itemCode)
    const row = page.locator('tbody tr', { hasText: itemCode })
    await row.getByRole('button', { name: 'Actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()

    const form = modal(page, /^Edit item$/)
    await expect(form.getByLabel('Code *')).toHaveAttribute('readonly', '')
    await expect(form.locator('#item-pricing-type')).toBeDisabled()
    await expect(form).toContainText('The pricing type cannot change once the item has prices.')
  })
})

test.describe('A role that edits the catalog but cannot see fees', () => {
  test('saving an item and a price does not clear the fee it never received', async ({ as }) => {
    // Arrange as Finance: a cost-plus item with a default fee and a price with its own fee.
    const finance = await apiAs('Finance')
    const categories = ((await (await finance.get('/api/v1/invoice-line-categories')).json()) as { data: { id: string }[] }).data
    const itemCode = code('BLIND')
    const made = await finance.post('/api/v1/service-items', {
      data: { categoryId: categories[0].id, code: itemCode, name: `E2E blind ${stamp}`, pricingType: 'cost_plus_percent', defaultFeePct: '15' },
    })
    expect(made.status()).toBe(201)
    const itemId = ((await made.json()) as { data: { id: string } }).data.id
    const priced = await finance.post(`/api/v1/service-items/${itemId}/prices`, { data: { currency: 'USD', feePct: '9', validFrom: '2026-01-01' } })
    expect(priced.status()).toBe(201)
    const priceId = ((await priced.json()) as { data: { id: string } }).data.id

    // Admin grants Ops catalog.manage on the Roles screen's API, but not costs.view.
    const admin = await apiAs('Admin')
    type Matrix = { capabilities: { key: string; roles: string[] }[] }
    const matrix = (await (await admin.get('/api/v1/admin/permissions')).json()) as Matrix
    const original = Object.fromEntries(matrix.capabilities.map((c) => [c.key, c.roles]))
    const granted = { ...original, 'catalog.manage': [...new Set([...original['catalog.manage'], 'Ops'])] }

    try {
      expect((await admin.put('/api/v1/admin/permissions', { data: { permissions: granted } })).status()).toBe(200)

      const page = await as('Ops')
      await openCatalog(page)
      await expect(page.getByRole('button', { name: 'Add item' })).toBeVisible() // the new grant reached the screen
      await expect(page.getByRole('columnheader', { name: 'Default fee (%)' })).toHaveCount(0) // costs.view did not
      await page.getByPlaceholder('Search…').fill(itemCode)
      const row = page.locator('tbody tr', { hasText: itemCode })
      await expect(row).toHaveCount(1)

      // Rename the item: the fee field is empty and not required, and the stored fee must survive.
      await row.getByRole('button', { name: 'Actions' }).click()
      await page.getByRole('menuitem', { name: 'Edit' }).click()
      const form = modal(page, /^Edit item$/)
      await expect(form.getByLabel('Default fee (%)')).toHaveValue('')
      await expect(form).toContainText('Leave empty to keep the current fee.')
      await form.getByLabel('Name *').fill(`E2E blind renamed ${stamp}`)
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(form).toBeHidden()

      // Edit the price's notes: same rule for the price's own fee.
      await row.getByRole('button', { name: `Prices of ${itemCode}` }).click()
      const list = modal(page, /^Prices · /)
      await list.getByRole('button', { name: 'Edit' }).click()
      const priceForm = modal(page, /^Edit price$/)
      await priceForm.getByLabel('Notes').fill('renewed by ops')
      await priceForm.getByRole('button', { name: 'Save' }).click()
      await expect(priceForm).toBeHidden()
      await expect(list).toContainText('renewed by ops')

      // Finance still sees both fees, untouched.
      const itemNow = ((await (await finance.get('/api/v1/service-items', { params: { search: itemCode } })).json()) as { data: { name: string; default_fee_pct: string }[] }).data[0]
      expect(itemNow.name).toBe(`E2E blind renamed ${stamp}`)
      expect(itemNow.default_fee_pct).toBe('15.00')
      const pricesNow = ((await (await finance.get(`/api/v1/service-items/${itemId}/prices`)).json()) as { data: { id: string; fee_pct: string; notes: string }[] }).data
      expect(pricesNow.find((p) => p.id === priceId)).toMatchObject({ fee_pct: '9.00', notes: 'renewed by ops' })
    } finally {
      // Whatever happened above, the other specs must see the default matrix again.
      await admin.put('/api/v1/admin/permissions', { data: { permissions: original } })
      await admin.dispose()
      await finance.dispose()
    }
  })
})

test.describe('Ops reads the catalog', () => {
  test('sees items and unit prices, but no Add button, no row menu and no fee column', async ({ as }) => {
    // Arrange through the API as Finance: one fixed-unit item with a price, one cost-plus item with a default fee.
    const finance = await apiAs('Finance')
    const categories = ((await (await finance.get('/api/v1/invoice-line-categories')).json()) as { data: { id: string }[] }).data
    const fixedCode = code('OPSFIX')
    const plusCode = code('OPSCP')
    const fixed = await finance.post('/api/v1/service-items', {
      data: { categoryId: categories[0].id, code: fixedCode, name: `E2E pilotage ${stamp}`, pricingType: 'fixed_unit', unit: 'per move' },
    })
    expect(fixed.status()).toBe(201)
    const fixedId = ((await fixed.json()) as { data: { id: string } }).data.id
    expect((await finance.post(`/api/v1/service-items/${fixedId}/prices`, { data: { currency: 'USD', unitPrice: '250', validFrom: '2026-01-01' } })).status()).toBe(201)
    const plus = await finance.post('/api/v1/service-items', {
      data: { categoryId: categories[0].id, code: plusCode, name: `E2E cost plus ${stamp}`, pricingType: 'cost_plus_percent', defaultFeePct: '15' },
    })
    expect(plus.status()).toBe(201)
    const plusId = ((await plus.json()) as { data: { id: string } }).data.id
    expect((await finance.post(`/api/v1/service-items/${plusId}/prices`, { data: { currency: 'USD', feePct: '9', validFrom: '2026-01-01' } })).status()).toBe(201)
    await finance.dispose()

    const page = await as('Ops')
    await openCatalog(page)

    await expect(page.getByRole('button', { name: 'Add item' })).toHaveCount(0)
    await expect(page.getByRole('columnheader', { name: 'Default fee (%)' })).toHaveCount(0)

    await page.getByPlaceholder('Search…').fill(`E2E-${stamp}-OPS`)
    const fixedRow = page.locator('tbody tr', { hasText: fixedCode })
    const plusRow = page.locator('tbody tr', { hasText: plusCode })
    await expect(fixedRow).toHaveCount(1)
    await expect(plusRow).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Actions' })).toHaveCount(0)
    await expect(plusRow).not.toContainText('15.00%')

    // the unit price is readable, and the dialog offers no editing
    await fixedRow.getByRole('button', { name: `Prices of ${fixedCode}` }).click()
    const list = modal(page, /^Prices · /)
    await expect(list.locator('tbody tr', { hasText: 'General price' })).toContainText('250.00')
    await expect(list.getByRole('button', { name: 'Add price' })).toHaveCount(0)
    await expect(list.getByRole('button', { name: 'Edit' })).toHaveCount(0)
    await expect(list.getByRole('button', { name: 'Delete' })).toHaveCount(0)
    await list.getByRole('button', { name: 'Close' }).first().click()
    await expect(list).toBeHidden()

    // a cost-plus item's fee stays out of the price table too
    await plusRow.getByRole('button', { name: `Prices of ${plusCode}` }).click()
    const plusList = modal(page, /^Prices · /)
    await expect(plusList.getByRole('columnheader', { name: /Fee/ })).toHaveCount(0)
    await expect(plusList).not.toContainText('9.00%')

    // and the API itself leaves the fee out (absent, not null)
    const ops = await apiAs('Ops')
    const body = (await (await ops.get('/api/v1/service-items', { params: { search: plusCode } })).json()) as { data: Record<string, unknown>[] }
    expect(body.data).toHaveLength(1)
    expect('default_fee_pct' in body.data[0]).toBe(false)
    await ops.dispose()
  })
})
