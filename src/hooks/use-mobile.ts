/**
 * ============================================================================
 * @file use-mobile.ts
 * @description Custom hook pendeteksi ukuran layar mobile (`< 768px`) untuk
 *              mengontrol perilaku responsif Sidebar dan komponen tabel/kartu.
 *
 * ALUR KERJA (VIEWPORT DETECTION FLOW):
 * 1. Menginisialisasi state `isMobile` secara sinkron dari `window.innerWidth`
 *    agar render pertama langsung akurat tanpa kedipan maupun efek sinkron.
 * 2. Mendaftarkan listener `matchMedia` pada breakpoint 768px untuk pembaruan
 *    reaktif saat ukuran jendela berubah.
 * ============================================================================
 */

import * as React from 'react'

// ============================================================================
// 1. KONSTANTA & CUSTOM HOOK (CONSTANTS & MAIN HOOK)
// ============================================================================

const MOBILE_BREAKPOINT = 768

/**
 * Mengembalikan `true` jika lebar viewport lebih kecil dari breakpoint `md` (768px).
 */
export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = React.useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < MOBILE_BREAKPOINT : false,
  )

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    }
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  return isMobile
}
