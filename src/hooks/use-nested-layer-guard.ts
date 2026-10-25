import { useCallback, useEffect, useRef } from 'react'

/**
 * Overlay layers that can sit on top of a modal Dialog/Sheet: Select/combobox lists, dropdown menus,
 * confirm dialogs and popovers. All of them are portalled to <body>, i.e. OUTSIDE the modal content.
 */
const NESTED_LAYER = '[role="listbox"], [role="menu"], [role="alertdialog"], [role="dialog"]'
/** The modal contents themselves also carry role="dialog"; they are the host, not a nested layer. */
const HOST = '[data-slot="dialog-content"], [data-slot="sheet-content"]'

export function hasOpenNestedLayer(root: ParentNode = document): boolean {
  for (const el of root.querySelectorAll(NESTED_LAYER)) {
    if (!el.closest(HOST)) return true
  }
  return false
}

/**
 * Why this exists: while a nested layer (e.g. a Select list) is open, Radix makes the modal content
 * pointer-events:none, so a click lands on the modal OVERLAY. The nested layer closes on that very
 * pointerdown, the modal layer turns interactive again inside the same event, and it then reads the
 * overlay hit as "click outside" and closes as well. One click closes both.
 *
 * Fix: remember, in the capture phase (before any Radix listener runs), whether a nested layer was open
 * when the pointer went down. If it was, that click belongs to the nested layer and must not dismiss the
 * modal. A click on the backdrop with nothing nested open still closes the modal as before.
 *
 * Use the returned handler for both `onPointerDownOutside` and `onInteractOutside`.
 */
export function useNestedLayerGuard() {
  const nestedAtPointerDown = useRef(false)

  useEffect(() => {
    const remember = () => { nestedAtPointerDown.current = hasOpenNestedLayer() }
    document.addEventListener('pointerdown', remember, true)
    return () => document.removeEventListener('pointerdown', remember, true)
  }, [])

  return useCallback((event: Event) => {
    if (nestedAtPointerDown.current) event.preventDefault()
  }, [])
}
