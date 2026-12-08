/**
 * ============================================================================
 * @file use-dirty.ts
 * @description Custom hook pelacak status perubahan form (`dirty state`) pada
 *              dialog agar penutupan modal tidak menghilangkan data yang belum disimpan.
 *
 * ALUR KERJA (DIRTY TRACKING FLOW):
 * 1. Menyerialisasi `value` form yang dapat diedit menjadi string JSON.
 * 2. Menangkap `baseline` tepat pada render ketika `open` berubah menjadi `true`.
 * 3. Mengembalikan `true` selama modal terbuka dan state saat ini berbeda dari `baseline`.
 * ============================================================================
 */

import { useState } from 'react'

// ============================================================================
// 1. CUSTOM HOOK (MAIN HOOK)
// ============================================================================

/**
 * True while a form dialog holds edits that differ from what it opened with.
 *
 * `value` is the editable form state (anything JSON-serialisable). The baseline is captured in the same
 * render in which `open` turns true — callers set the form and open the dialog in one handler, so that
 * render already carries the initial values. Pass only the fields the user edits: server-owned data
 * (ids, uploaded attachments, totals) would make a pristine form look dirty.
 */
export function useDirty(open: boolean, value: unknown): boolean {
  const serialized = JSON.stringify(value)
  const [wasOpen, setWasOpen] = useState(open)
  const [baseline, setBaseline] = useState<string | null>(open ? serialized : null)

  if (open !== wasOpen) {
    setWasOpen(open)
    setBaseline(open ? serialized : null)
  }

  return open && baseline !== null && baseline !== serialized
}
