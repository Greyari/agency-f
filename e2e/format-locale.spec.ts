import { test, expect } from './support/test'
import { apiAs } from './support/api'
import { authFile, BASE_URL } from './support/session'
import { addItemViaApi, createJobOrder, modal, rowOf, uniqueStamp } from './support/job-sheet'

/**
 * Money, quantities and prices are written the way the browser's locale writes numbers, with BOTH separators from the
 * same place. An id-ID browser reads 1.234,50; the first version of the job sheet formatter grouped with the locale but
 * hard-coded the decimal point and printed 1.234.50. Every other spec runs in en-US, so this one runs the screens in id-ID
 * (the interface stays English: only the number format is under test).
 */

const stamp = uniqueStamp()
const CODE = `E2E-${stamp}-LOC`

test('the job sheet, the billing card, the invoice and the catalog all write 1.234,50 in an id-ID browser', async ({ browser }) => {
  const finance = await apiAs('Finance')
  const categoryId = ((await (await finance.get('/api/v1/invoice-line-categories')).json()) as { data: { id: string }[] }).data[0].id

  // a catalog item with a general price of 1234.50
  const catalog = await finance.post('/api/v1/service-items', { data: { categoryId, code: CODE, name: `E2E locale ${stamp}`, pricingType: 'fixed_unit', unit: 'per day' } })
  expect(catalog.status()).toBe(201)
  const catalogId = ((await catalog.json()) as { data: { id: string } }).data.id
  expect((await finance.post(`/api/v1/service-items/${catalogId}/prices`, { data: { currency: 'USD', unitPrice: '1234.5', validFrom: '2020-01-01' } })).status()).toBe(201)

  // a job order with one item: quantity 1500.5, billing amount 1234.50, and a draft invoice for all of it
  const jo = await createJobOrder('Locale', stamp)
  const description = `E2E locale item ${stamp}`
  const item = await addItemViaApi('Admin', jo.id, { description, categoryId, qty: '1500.5', billingAmount: '1234.50' })
  const made = await finance.post('/api/v1/invoices', { data: { jobOrderId: jo.id, type: 'pre_departure', lines: [{ jobOrderItemId: item.id }] } })
  expect(made.status()).toBe(201)
  const invoiceId = ((await made.json()) as { data: { id: string } }).data.id
  await finance.dispose()

  const context = await browser.newContext({ storageState: authFile('Finance'), baseURL: BASE_URL, locale: 'id-ID', viewport: { width: 1280, height: 800 } })
  await context.addInitScript(() => { try { localStorage.setItem('i18nextLng', 'en') } catch { /* private mode */ } })
  const page = await context.newPage()
  try {
    expect(await page.evaluate(() => (1234.5).toLocaleString(undefined, { minimumFractionDigits: 2 }))).toBe('1.234,50') // the browser really is id-ID

    await page.goto(`/job-orders/${jo.id}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(jo.vessel)
    const row = rowOf(page, description)
    await expect(row).toContainText('1.500,5') // the quantity
    await expect(row).toContainText('1.234,50') // the billing amount
    await expect(row).not.toContainText('1.234.50')
    await expect(page.getByTestId('job-sheet-totals')).toContainText('USD 1.234,50')
    await expect(page.getByTestId('billing-totals')).toContainText('USD 1.234,50')
    await expect(page.getByTestId('billing-invoices')).toContainText('USD 1.234,50')

    await page.goto(`/invoices/${invoiceId}`)
    await expect(page.getByTestId('invoice-total')).toHaveText('USD 1.234,50')
    await expect(page.getByTestId('invoice-line')).toContainText('1.234,50')

    await page.goto('/invoices')
    await expect(page.getByTestId('invoice-row').filter({ hasText: jo.jo_number }).first()).toContainText('USD 1.234,50')

    // the builder's preview is written the same way
    await page.goto(`/job-orders/${jo.id}`)
    await page.getByTestId('billing-card').getByRole('button', { name: 'Create invoice' }).click()
    await expect(page.getByTestId('invoice-builder')).toHaveAttribute('data-state', 'open')
    await expect(page.getByTestId('invoice-builder').getByTestId('builder-left')).toHaveText('0,00')

    // the catalog's price table used its own formatter before: it is the same one now
    await page.goto('/reference/service-items')
    await page.getByPlaceholder('Search…').fill(CODE)
    await page.getByRole('button', { name: `Prices of ${CODE}` }).click()
    const prices = modal(page, /^Prices/)
    await expect(prices).toContainText('1.234,50')
    await expect(prices).not.toContainText('1.234.50')
  } finally {
    await context.close()
  }
})
