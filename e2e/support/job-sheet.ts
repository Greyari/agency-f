import { expect, type Page } from './test'
import { apiAs } from './api'

/**
 * Helpers shared by the specs that work on a job order's job sheet (job-sheet, invoice-journey, ...): arranging the state
 * a test starts from through the API, and driving the job sheet screens.
 */

/** A modal by its title. Stacked modals share the data-slot, and Radix hides the lower one from getByRole. */
export const modal = (page: Page, title: string | RegExp) =>
  page.locator('[data-slot="dialog-content"]').filter({ has: page.locator('[data-slot="dialog-title"]', { hasText: title }) })

/** Unique per spec file and run, for catalog codes and vessel names (the isolated database outlives a run). */
export const uniqueStamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`.toUpperCase()

export interface Made { id: string; jo_number: string; vessel: string }

/** An Ops-created job order on the water (or lost), in `currency`. */
export async function createJobOrder(label: string, stamp: string, status: 'ongoing' | 'lost' = 'ongoing', currency = 'USD'): Promise<Made> {
  const ops = await apiAs('Ops')
  const vessel = `E2E MV ${label} ${stamp}`
  const res = await ops.post('/api/v1/job-orders', { data: { vesselName: vessel, currency, status } })
  expect(res.status(), 'create job order').toBe(201)
  const body = ((await res.json()) as { data: { id: string; jo_number: string } }).data
  await ops.dispose()
  return { ...body, vessel }
}

/** Adds an item the way Ops/PR would, without the UI: used to arrange the state a test starts from. */
export async function addItemViaApi(role: 'Ops' | 'PR' | 'Admin', jobOrderId: string, data: Record<string, unknown>) {
  const api = await apiAs(role)
  const res = await api.post(`/api/v1/job-orders/${jobOrderId}/items`, {
    data: { source: 'by_request', serviceDate: '2026-06-15', qty: '1', ...data },
  })
  expect(res.status(), `add item as ${role}`).toBe(201)
  const item = ((await res.json()) as { data: { id: string } }).data
  await api.dispose()
  return item
}

export const openSheet = async (page: Page, jo: Made) => {
  await page.goto(`/job-orders/${jo.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(jo.vessel)
}

export const rowOf = (page: Page, text: string | RegExp) => page.getByTestId('job-sheet-row').filter({ hasText: text })

/** Picks a catalog item in the add dialog by typing its code. */
export async function pickCatalogItem(page: Page, form: ReturnType<typeof modal>, code: string) {
  await form.getByRole('combobox', { name: 'Catalog item' }).click()
  await page.locator('[data-slot="command-input"]').fill(code)
  await page.getByRole('option', { name: new RegExp(code) }).click()
}

export async function openEdit(page: Page, row: ReturnType<typeof rowOf>) {
  await row.getByRole('button', { name: 'Actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const form = modal(page, /^Edit item$/)
  await expect(form).toHaveAttribute('data-state', 'open')
  return form
}
