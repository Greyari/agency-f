/**
 * ============================================================================
 * @file PageBreadcrumbs.tsx
 * @description Komponen navigasi breadcrumb konsisten di bagian kiri atas
 *              setiap halaman agar pengguna selalu melihat posisi halaman serta
 *              konteks entitas induknya (mis. `Job Orders > JO-2026-001 > Edit`).
 *
 * ALUR KERJA (BREADCRUMB RENDER FLOW):
 * 1. Menerima daftar `items` berurutan (`{ label, to? }`).
 * 2. Merender setiap item selain yang terakhir sebagai tautan React Router
 *    jika `to` tersedia, dipisahkan oleh `<BreadcrumbSeparator />`.
 * 3. Merender item terakhir sebagai `<BreadcrumbPage>` aktif non-tautan.
 * ============================================================================
 */

import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { cn } from '@/lib/utils'

// ============================================================================
// 1. DEFINISI TIPE DATA (TYPES & INTERFACES)
// ============================================================================

/**
 * Satu segmen jalur breadcrumb halaman.
 */
export interface BreadcrumbSegment {
  /** Teks tampilan segmen breadcrumb. */
  label: string
  /** Rute tujuan jika segmen dapat diklik untuk kembali ke level induk. */
  to?: string
}

/**
 * Properti komponen `<PageBreadcrumbs>`.
 */
export interface PageBreadcrumbsProps {
  /** Daftar segmen breadcrumb dari akar hingga halaman aktif. */
  items: BreadcrumbSegment[]
  /** Kelas CSS tambahan pada kontainer `<nav>`. */
  className?: string
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Merender jejak navigasi breadcrumb yang aksesibel dan responsif.
 */
export default function PageBreadcrumbs({ items, className }: PageBreadcrumbsProps) {
  if (items.length === 0) return null

  return (
    <Breadcrumb className={cn('min-w-0', className)}>
      <BreadcrumbList className="text-xs sm:text-[13px]">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <Fragment key={`${item.label}-${index}`}>
              <BreadcrumbItem className="min-w-0">
                {!isLast && item.to ? (
                  <BreadcrumbLink asChild>
                    <Link
                      to={item.to}
                      className="max-w-[200px] truncate text-muted-foreground transition-colors hover:text-foreground sm:max-w-[280px]"
                    >
                      {item.label}
                    </Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="max-w-[240px] truncate font-medium text-foreground sm:max-w-[360px]">
                    {item.label}
                  </BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {!isLast && <BreadcrumbSeparator />}
            </Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
