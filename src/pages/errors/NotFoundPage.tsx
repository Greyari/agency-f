/**
 * ============================================================================
 * @file NotFoundPage.tsx
 * @description Halaman fallback HTTP 404 ketika pengguna membuka URL rute yang
 *              tidak terdaftar atau ID sumber daya tidak ditemukan.
 *
 * ALUR KERJA (RENDERING FLOW):
 * 1. Menampilkan penanda kode 404 dengan aksen palet Antique Gold (`#C7A961`).
 * 2. Menyediakan tombol pill kembali ke `/dashboard`.
 * ============================================================================
 */

import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, SearchX } from 'lucide-react'
import { Button } from '@/components/ui/button'

// ============================================================================
// 1. KOMPONEN UTAMA (NOT FOUND PAGE)
// ============================================================================

/**
 * Merender tampilan 404 yang konsisten dengan tema Light & Dark Mode aplikasi.
 */
export default function NotFoundPage() {
  const { t } = useTranslation()

  return (
    <div
      data-testid="not-found-page"
      className="flex min-h-[65vh] w-full items-center justify-center px-4 py-12"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-2xs">
        <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl border border-gold-300/70 bg-gold-100 text-gold-text dark:border-gold-700/50 dark:bg-gold-900/30">
          <SearchX className="size-7" aria-hidden="true" />
        </div>

        <div className="font-mono text-5xl font-black tracking-tight text-gold-500/40 select-none">
          404
        </div>

        <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
          {t('notFound.title')}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t('notFound.body')}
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
