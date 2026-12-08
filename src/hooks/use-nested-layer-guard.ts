/**
 * ============================================================================
 * @file use-nested-layer-guard.ts
 * @description Pelindung interaksi Radix Dialog/Sheet agar klik pada portal
 *              lapisan bersarang (Select, DropdownMenu, AlertDialog) tidak ikut
 *              menutup modal induk secara tidak sengaja.
 *
 * ALUR KERJA (CAPTURE-PHASE GUARD FLOW):
 * 1. Pada fase capture `pointerdown`, memeriksa apakah terdapat overlay portal
 *    bersarang di luar host `[data-slot="dialog-content"]` / `[data-slot="sheet-content"]`.
 * 2. Menyimpan status tersebut di ref `nestedAtPointerDown`.
 * 3. Saat `onPointerDownOutside` / `onInteractOutside` dipicu, memanggil
 *    `event.preventDefault()` bila pointerdown berasal dari lapisan bersarang.
 * ============================================================================
 */

import { useCallback, useEffect, useRef } from 'react'

// ============================================================================
// 1. KONSTANTA & HELPER DETEKSI OVERLAY (SELECTORS & HELPERS)
// ============================================================================

/**
 * Overlay layers that can sit on top of a modal Dialog/Sheet: Select/combobox lists, dropdown menus,
 * confirm dialogs and popovers. All of them are portalled to <body>, i.e. OUTSIDE the modal content.
 */
const NESTED_LAYER = '[role="listbox"], [role="menu"], [role="alertdialog"], [role="dialog"]'

/** The modal contents themselves also carry role="dialog"; they are the host, not a nested layer. */
const HOST = '[data-slot="dialog-content"], [data-slot="sheet-content"]'

/** Memeriksa apakah ada overlay bersarang yang sedang terbuka di luar kontainer dialog/sheet. */
export function hasOpenNestedLayer(root: ParentNode = document): boolean {
  for (const el of root.querySelectorAll(NESTED_LAYER)) {
    if (!el.closest(HOST)) return true
  }
  return false
}

// ============================================================================
// 2. CUSTOM HOOK GUARD (MAIN HOOK)
// ============================================================================

/**
 * Why this exists: while a nested layer (e.g. a Select list) is open, Radix makes the modal content
 * pointer-events:none, so a click lands on the modal OVERLAY. The nested layer closes on that very
 * pointerdown, the modal layer turns interactive again inside the same event, and it then reads the
 * overlay hit as "click outside" and closes as well. One click closes both.
 *
 * Use the returned handler for both `onPointerDownOutside` and `onInteractOutside`.
 */
export function useNestedLayerGuard() {
  const nestedAtPointerDown = useRef(false)

  useEffect(() => {
    const remember = () => {
      nestedAtPointerDown.current = hasOpenNestedLayer()
    }
    document.addEventListener('pointerdown', remember, true)
    return () => document.removeEventListener('pointerdown', remember, true)
  }, [])

  return useCallback((event: Event) => {
    if (nestedAtPointerDown.current) event.preventDefault()
  }, [])
}
