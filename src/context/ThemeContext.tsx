/**
 * ============================================================================
 * @file ThemeContext.tsx
 * @description Pengelola tema tampilan aplikasi (Light Mode & Dark Mode) dengan
 *              persistensi localStorage dan sinkronisasi kelas `.dark` pada root HTML.
 *
 * ALUR KERJA (THEME SYNCHRONIZATION FLOW):
 * 1. Saat inisialisasi, membaca kunci `vms_theme` (serta fallback `theme`) dari
 *    `localStorage`.
 * 2. Jika belum pernah disimpan, otomatis mengikuti preferensi sistem operasi
 *    (`prefers-color-scheme: dark`).
 * 3. Setiap kali `theme` berubah, menambahkan atau menghapus kelas `.dark` pada
 *    elemen akar `<html>` (`document.documentElement`) agar variabel warna OKLCH
 *    di `index.css` langsung bereaksi tanpa berkedip.
 * ============================================================================
 */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA TEMA (TYPES & CONSTANTS)
// ============================================================================

/** Nilai tema yang didukung oleh aplikasi. */
export type Theme = 'light' | 'dark'

/** Struktur nilai yang disediakan oleh ThemeContext. */
export interface ThemeContextType {
  /** Tema aktif saat ini (`"light"` atau `"dark"`). */
  theme: Theme
  /** Bernilai `true` jika sedang berada dalam mode gelap. */
  isDark: boolean
  /** Membalik tema antara mode terang dan gelap. */
  toggleTheme: () => void
  /** Menetapkan tema secara eksplisit dan menyimpannya ke localStorage. */
  setTheme: (theme: Theme) => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)

/** Kunci penyimpanan preferensi tema di localStorage browser. */
const THEME_STORAGE_KEY = 'vms_theme'

// ============================================================================
// 2. PROVIDER TEMA (THEME PROVIDER)
// ============================================================================

/**
 * Menyediakan state tema global dan menyinkronkan kelas `.dark` pada `<html>`.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  // --- A. State & Inisialisasi ---
  // [Tahap 1] Tentukan tema awal dari localStorage atau preferensi sistem operasi
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light'
    const saved = localStorage.getItem(THEME_STORAGE_KEY) ?? localStorage.getItem('theme')
    if (saved === 'light' || saved === 'dark') {
      return saved
    }
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark'
    }
    return 'light'
  })

  // --- B. Sinkronisasi DOM & Listener Sistem ---
  // [Tahap 2] Sinkronkan kelas `.dark` pada elemen <html> setiap kali state berubah
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
  }, [theme])

  // [Tahap 3] Dengarkan perubahan tema OS secara real-time jika user belum mengunci pilihan
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => {
      const saved = localStorage.getItem(THEME_STORAGE_KEY)
      if (!saved) {
        setThemeState(event.matches ? 'dark' : 'light')
      }
    }
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  // --- C. Handlers ---
  /** Menyimpan pilihan tema ke localStorage dan memperbarui state. */
  const setTheme = (newTheme: Theme) => {
    localStorage.setItem(THEME_STORAGE_KEY, newTheme)
    setThemeState(newTheme)
  }

  /** Beralih antara mode terang (`light`) dan gelap (`dark`). */
  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }

  // --- D. Render Provider ---
  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        toggleTheme,
        setTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

// ============================================================================
// 3. CUSTOM HOOK TEMA (THEME HOOK)
// ============================================================================

/**
 * Hook untuk mengakses status dan pengontrol tema (`theme`, `isDark`, `toggleTheme`, `setTheme`).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextType {
  const context = useContext(ThemeContext)
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return context
}
