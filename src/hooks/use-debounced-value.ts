/**
 * ============================================================================
 * @file use-debounced-value.ts
 * @description Custom hook untuk menunda pembaruan nilai input selama jeda
 *              waktu tertentu agar pencarian tidak memicu API request per ketukan.
 *
 * ALUR KERJA (DEBOUNCE FLOW):
 * 1. Menginisialisasi state `debounced` dengan nilai awal `value`.
 * 2. Menjadwalkan timer pembaruan setiap kali `value` atau `delay` berubah.
 * 3. Membatalkan timer lama pada cleanup effect sehingga hanya nilai stabil
 *    terakhir yang dikembalikan.
 * ============================================================================
 */

import { useEffect, useState } from 'react'

// ============================================================================
// 1. CUSTOM HOOK (MAIN HOOK)
// ============================================================================

/**
 * `value`, but only after it has stopped changing for `delay` ms.
 * Keeps a search box from firing a request per keystroke.
 */
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])

  return debounced
}
