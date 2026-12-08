/**
 * ============================================================================
 * @file ForbiddenPage.tsx
 * @description Halaman fallback HTTP 403 ketika pengguna yang sudah masuk
 *              mencoba mengakses rute di luar kapabilitas perannya.
 *
 * ALUR KERJA (RENDERING FLOW):
 * 1. Menampilkan penanda kode 403 beserta ikon peringatan akses terlarang.
 * 2. Menyediakan tautan pill kembali ke `/dashboard`.
 * ============================================================================
 */

import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'

// ============================================================================
// 1. KOMPONEN UTAMA (FORBIDDEN PAGE)
// ============================================================================

/**
 * Ditampilkan saat pengguna terautentikasi membuka halaman yang tidak diizinkan oleh perannya.
 */
export default function ForbiddenPage() {
  const { t } = useTranslation()

  return (
    <div
      role="alert"
      data-testid="forbidden-page"
      className="flex min-h-[65vh] w-full items-center justify-center px-4 py-12"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-2xs">
        <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl border border-gold-300/70 bg-gold-100 text-gold-text dark:border-gold-700/50 dark:bg-gold-900/30">
          <ShieldAlert className="size-7" aria-hidden="true" />
        </div>

        <div className="font-mono text-5xl font-black tracking-tight text-gold-500/40 select-none">
          403
        </div>

        <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
          {t('forbidden.title')}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t('forbidden.body')}
        </p>

        <Button
          asChild
          className="mt-6 rounded-full bg-primary px-6 font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
        >
          <Link to="/dashboard">
            <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
            {t('forbidden.back')}
          </Link>
        </Button>
      </div>
    </div>
  )
}
