/**
 * ============================================================================
 * @file PageHeader.tsx
 * @description Header halaman terpadu bergaya Golden Template yang memadukan
 *              `<PageBreadcrumbs />`, tombol kembali opsional, judul & lencana,
 *              subjudul deskriptif, serta slot tombol aksi di sisi kanan.
 *
 * ALUR KERJA (PAGE HEADER LAYOUT FLOW):
 * 1. Menampilkan baris breadcrumb di bagian kiri atas (`breadcrumbs`).
 * 2. Menyusun baris judul (`title`, `badge`, `backTo`, `subtitle`) secara responsif
 *    dengan tombol aksi (`actions`) yang sejajar di desktop dan turun rapi di mobile.
 * ============================================================================
 */

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import PageBreadcrumbs, { type BreadcrumbSegment } from '@/components/PageBreadcrumbs'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// ============================================================================
// 1. DEFINISI TIPE DATA (TYPES & INTERFACES)
// ============================================================================

export type { BreadcrumbSegment }

/**
 * Properti komponen `<PageHeader>`.
 */
export interface PageHeaderProps {
  /** Daftar segmen breadcrumb dari level induk hingga halaman aktif. */
  breadcrumbs: Array<{ label: string; to?: string }>
  /** Judul utama halaman (`<h1>`). */
  title: string
  /** Deskripsi singkat di bawah judul halaman (opsional). */
  subtitle?: string
  /** Lencana status atau metadata di sebelah judul (opsional). */
  badge?: ReactNode
  /** Rute tujuan untuk tombol kembali berbentuk ikon panah bulat (opsional). */
  backTo?: string
  /** Kumpulan tombol/kontrol aksi di sebelah kanan header (opsional). */
  actions?: ReactNode
  /** Kelas CSS tambahan untuk pembungkus header. */
  className?: string
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Header standar dengan breadcrumb top-left, judul, badge, dan aksi responsif.
 */
export default function PageHeader({
  breadcrumbs,
  title,
  subtitle,
  badge,
  backTo,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div className={cn('space-y-2.5', className)}>
      <PageBreadcrumbs items={breadcrumbs} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
          {backTo && (
            <Button
              asChild
              variant="outline"
              size="icon"
              className="mt-0.5 h-8 w-8 shrink-0 rounded-full border-border bg-card sm:mt-0"
              aria-label="Back"
            >
              <Link to={backTo}>
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
          )}

          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {title}
              </h1>
              {badge}
            </div>
            {subtitle && (
              <p className="text-xs text-muted-foreground sm:text-sm">{subtitle}</p>
            )}
          </div>
        </div>

        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
    </div>
  )
}
