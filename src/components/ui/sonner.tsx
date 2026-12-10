/**
 * ============================================================================
 * @file sonner.tsx
 * @description Wrapper komponen toast notifikasi Sonner yang tersinkronisasi
 *              dengan ThemeContext aplikasi (Light & Dark Mode).
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Membaca tema aktif (`theme`) dari `useTheme()` milik `ThemeContext`.
 * 2. Merender `<Sonner>` dengan ikon Lucide yang konsisten dan variabel CSS
 *    berbasis token tema OKLCH.
 * ============================================================================
 */

import type { CSSProperties } from 'react'
import {
  CircleCheck,
  Info,
  LoaderCircle,
  OctagonX,
  TriangleAlert,
} from 'lucide-react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useTheme } from '@/context/ThemeContext'

// ============================================================================
// 1. KOMPONEN TOASTER (MAIN COMPONENT)
// ============================================================================

/**
 * Menampilkan container toast mengambang dengan tema adaptif.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      icons={{
        success: <CircleCheck className="h-4 w-4 text-success" />,
        info: <Info className="h-4 w-4 text-foreground" />,
        warning: <TriangleAlert className="h-4 w-4 text-warning" />,
        error: <OctagonX className="h-4 w-4 text-destructive" />,
        loading: <LoaderCircle className="h-4 w-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            'group toast cn-toast group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton:
            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
