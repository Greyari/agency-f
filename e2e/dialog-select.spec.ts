import { test, expect, type Page } from './support/test'

/**
 * Regression suite for "a dropdown inside a modal closes the modal".
 *
 * Root cause (reproduced 2026-10-26): while a Radix Select is open the dialog content is
 * pointer-events:none, so a click lands on the dialog OVERLAY. The Select closes on that pointerdown,
 * the dialog layer becomes interactive again within the same event, and it then treats the overlay
 * hit as a click outside the dialog and closes too.
 *
 * Every scenario runs for BOTH dropdown kinds used in the app: the searchable list (Popover + cmdk) and
 * the plain Radix Select. Every click goes through page.mouse / touchscreen on purpose: locator.click()
 * refuses to click an element that is covered, which would hide exactly the behaviour under test.
 * Locators avoid ARIA roles for the dialog/title because Radix marks everything outside an open list aria-hidden.
 */

async function openJobOrderDialog(page: Page) {
  await page.goto('/job-orders?status=enquiry')
  await page.getByRole('button', { name: 'New job order' }).click()
  const dialog = page.locator('[data-slot="dialog-content"]')
  await expect(dialog).toHaveAttribute('data-state', 'open')
  return dialog
}

async function center(locator: ReturnType<Page['locator']>) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('element has no bounding box')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

type Dialog = ReturnType<Page['locator']>

// In the "New job order" form the comboboxes are, in order: Client (searchable), Marketing PIC (searchable),
// Ops PIC (searchable), Currency (plain Radix Select).
const kinds: Record<string, (dialog: Dialog) => ReturnType<Page['locator']>> = {
  'searchable list': (dialog) => dialog.locator('[role="combobox"]').nth(0),
  'plain select': (dialog) => dialog.locator('[role="combobox"]').nth(3),
}

for (const [kind, trigger] of Object.entries(kinds)) {
  test.describe(`${kind} inside a modal`, () => {
    test('choosing an option keeps the modal open and applies the value', async ({ as }) => {
      const page = await as('Admin')
      const dialog = await openJobOrderDialog(page)
      await trigger(dialog).click()
      const options = page.locator('[role="option"]')
      await expect(options.first()).toBeVisible()
      const second = options.nth(1)
      const label = ((await second.innerText()) ?? '').trim().split('\n')[0]
      const at = await center(second)
      await page.mouse.click(at.x, at.y)

      await expect(page.locator('[role="listbox"]')).toBeHidden()
      await expect(dialog).toHaveAttribute('data-state', 'open')
      await expect(trigger(dialog)).toContainText(label.split('·')[0].trim())
    })

    test('clicking inside the modal while a list is open closes only the list', async ({ as }) => {
      const page = await as('Admin')
      const dialog = await openJobOrderDialog(page)
      await trigger(dialog).click()
      await expect(page.locator('[role="listbox"]')).toBeVisible()

      const at = await center(dialog.locator('[data-slot="dialog-title"]'))
      await page.mouse.click(at.x, at.y)

      await expect(page.locator('[role="listbox"]')).toBeHidden()
      await expect(dialog).toHaveAttribute('data-state', 'open')
    })

    test('clicking the backdrop while a list is open closes only the list', async ({ as }) => {
      const page = await as('Admin')
      const dialog = await openJobOrderDialog(page)
      await trigger(dialog).click()
      await expect(page.locator('[role="listbox"]')).toBeVisible()

      await page.mouse.click(8, 8) // far corner: backdrop, outside both the modal and the list
      await expect(page.locator('[role="listbox"]')).toBeHidden()
      await expect(dialog).toHaveAttribute('data-state', 'open')

      // The next backdrop click is a real one and closes the (untouched) modal.
      await page.mouse.click(8, 8)
      await expect(dialog).toBeHidden()
    })

    test('Escape closes the list first and the modal second', async ({ as }) => {
      const page = await as('Admin')
      const dialog = await openJobOrderDialog(page)
      await trigger(dialog).click()
      await expect(page.locator('[role="listbox"]')).toBeVisible()

      await page.keyboard.press('Escape')
      await expect(page.locator('[role="listbox"]')).toBeHidden()
      await expect(dialog).toHaveAttribute('data-state', 'open')

      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    })

    test('scrolling the list does not close anything', async ({ as }) => {
      const page = await as('Admin')
      const dialog = await openJobOrderDialog(page)
      await trigger(dialog).click()
      const listbox = page.locator('[role="listbox"]')
      await expect(listbox).toBeVisible()
      const options = page.locator('[role="option"]')
      const at = await center(options.nth(Math.min(2, (await options.count()) - 1)))
      await page.mouse.move(at.x, at.y)
      await page.mouse.wheel(0, 400)
      await expect(listbox).toBeVisible()
      await expect(dialog).toHaveAttribute('data-state', 'open')
    })

    test('@touch tapping an option does not click through to the modal', async ({ as }) => {
      const page = await as('Admin')
      const dialog = await openJobOrderDialog(page)
      await trigger(dialog).tap()
      const options = page.locator('[role="option"]')
      await expect(options.first()).toBeVisible()
      const target = options.nth(1)
      const label = ((await target.innerText()) ?? '').trim().split('\n')[0]
      const at = await center(target)
      await page.touchscreen.tap(at.x, at.y)

      await expect(page.locator('[role="listbox"]')).toBeHidden()
      await expect(dialog).toHaveAttribute('data-state', 'open')
      await expect(trigger(dialog)).toContainText(label.split('·')[0].trim())
    })
  })
}
