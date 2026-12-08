/**
 * ============================================================================
 * @file ResponsiveTable.tsx
 * @description Komponen tabel data responsif standar Golden Template:
 *              - Desktop (`md:block`): Tabel full-width fluid dengan tombol aksi
 *                ikon inline + Tooltip saat hover dan perataan kolom fleksibel.
 *              - Mobile (`md:hidden`): Kartu bertumpuk rapi dengan checkbox
 *                opsional di kiri atas, menu aksi 3 titik (`MoreVertical`) di
 *                pojok kanan atas, dan baris label–nilai di bawahnya.
 *
 * ALUR KERJA (RENDERING FLOW):
 * 1. Menangani status loading, error (dengan tombol coba lagi), dan data kosong.
 * 2. Pada desktop (`md:block`), merender `<Table>` penuh lebar dengan header
 *    kapital halus, klik baris opsional, dan kolom aksi ikon + tooltip.
 * 3. Pada mobile (`md:hidden`), memisahkan kolom `select` (jika ada) dan kolom
 *    utama sebagai header kartu, lalu menyusun kolom lain sebagai key-value rows.
 * ============================================================================
 */

import type { ComponentType, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Inbox, MoreVertical } from 'lucide-react'
import { useIsMobile } from '@/hooks/use-mobile'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

// ============================================================================
// 1. DEFINISI TIPE DATA (TYPES & INTERFACES)
// ============================================================================

/**
 * Definisi satu kolom pada `<ResponsiveTable>`.
 */
export interface TableColumn<T> {
  /** Identitas unik kolom (`"select"` diperlakukan khusus sebagai checkbox header kartu mobile). */
  key: string
  /** Label teks polos untuk header kolom desktop dan label baris kartu mobile. */
  header: string
  /** Elemen React opsional khusus header desktop (mis. checkbox "Pilih Semua"). */
  headerNode?: ReactNode
  /** Perataan teks kolom pada desktop (`"left"`, `"right"`, atau `"center"`). */
  align?: 'left' | 'right' | 'center'
  /** Kelas CSS tambahan untuk header & sel desktop. */
  className?: string
  /** Fungsi perender isi sel baris. */
  render: (row: T) => ReactNode
  /** Atribut `title` opsional untuk nilai yang dipotong (`truncate`). */
  title?: (row: T) => string | undefined
  /** Sembunyikan kolom ini di badan kartu mobile jika sudah diwakili di header. */
  mobileHidden?: boolean
}

/**
 * Definisi aksi per baris yang dirender sebagai tombol ikon desktop dan menu mobile.
 */
export interface RowAction<T> {
  /** Identitas unik aksi. */
  key: string
  /** Label aksi untuk tooltip desktop dan item dropdown mobile. */
  label: string
  /** Komponen ikon Lucide. */
  icon: ComponentType<{ className?: string }>
  /** Callback saat aksi diklik. */
  onClick: (row: T) => void
  /** Menandai aksi destruktif (hapus/batalkan) dengan warna merah. */
  destructive?: boolean
  /** Menyembunyikan aksi secara dinamis per baris. */
  hidden?: (row: T) => boolean
  /** Menonaktifkan tombol aksi secara dinamis per baris. */
  disabled?: (row: T) => boolean
}

/**
 * Properti komponen `<ResponsiveTable>`.
 */
export interface ResponsiveTableProps<T> {
  /** Daftar baris data yang akan dirender. */
  rows: T[]
  /** Ekstraktor key unik tiap baris. */
  rowKey: (row: T) => string | number
  /** Konfigurasi kolom tabel. */
  columns: TableColumn<T>[]
  /** Daftar aksi per baris (opsional). */
  actions?: RowAction<T>[]
  /** Handler klik baris (opsional). */
  onRowClick?: (row: T) => void
  /** Kelas CSS dinamis tambahan per baris/kartu (opsional). */
  rowClassName?: (row: T) => string | undefined
  /** Atribut `data-testid` opsional per baris/kartu. */
  rowTestId?: (row: T) => string | undefined
  /** Atribut `data-testid` opsional untuk pembungkus tabel. */
  testId?: string
  /** Status sedang memuat data. */
  isLoading?: boolean
  /** Status gagal memuat data. */
  isError?: boolean
  /** Callback tombol coba lagi saat `isError` bernilai true. */
  onRetry?: () => void
  /** Teks khusus saat data kosong. */
  emptyText?: string
  /** Aksi opsional di bawah pesan kosong (mis. tombol Tambah). */
  emptyAction?: ReactNode
  /** Teks khusus saat loading. */
  loadingText?: string
  /** Teks khusus saat error. */
  errorText?: string
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Merender tabel penuh lebar pada desktop (`md:block`) dan daftar kartu bertumpuk
 * pada perangkat mobile (`md:hidden`).
 */
export default function ResponsiveTable<T>({
  rows,
  rowKey,
  columns,
  actions = [],
  onRowClick,
  rowClassName,
  rowTestId,
  testId,
  isLoading = false,
  isError = false,
  onRetry,
  emptyText,
  emptyAction,
  loadingText,
  errorText,
}: ResponsiveTableProps<T>) {
  // --- A. Lokalisasi & Persiapan Kolom ---
  const { t, i18n } = useTranslation()
  const isMobile = useIsMobile()
  const isId = i18n.language?.startsWith('id')

  const resolvedEmptyText =
    emptyText ?? t('common.noData', isId ? 'Tidak ada data.' : 'No records found.')
  const resolvedLoadingText =
    loadingText ?? t('common.loading', isId ? 'Memuat...' : 'Loading...')
  const resolvedErrorText =
    errorText ?? t('common.loadError', isId ? 'Gagal memuat data.' : 'Could not load data.')
  const retryLabel = t('common.retry', isId ? 'Coba Lagi' : 'Retry')
  const actionsLabel = t('common.actions', isId ? 'Aksi' : 'Actions')

  const hasActions = actions.length > 0
  const selectCol = columns.find((col) => col.key === 'select')
  const dataCols = columns.filter((col) => col.key !== 'select')

  const alignClass = (align?: 'left' | 'right' | 'center') => {
    if (align === 'right') return 'text-right'
    if (align === 'center') return 'text-center'
    return 'text-left'
  }

  // --- B. State Kosong / Memuat / Galat ---
  // [Tahap 1] Tampilkan skeleton loading jika masih mengambil data
  if (isLoading) {
    return (
      <div className="rounded-xl border border-border bg-card py-12 text-center text-sm text-muted-foreground shadow-2xs">
        {resolvedLoadingText}
      </div>
    )
  }

  // [Tahap 2] Tampilkan status galat beserta tombol muat ulang (data-slot="query-error" untuk kompatibilitas E2E)
  if (isError) {
    return (
      <div
        role="alert"
        data-slot="query-error"
        className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 py-10 text-center text-sm text-destructive"
      >
        <p>{resolvedErrorText}</p>
        {onRetry && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        )}
      </div>
    )
  }

  // [Tahap 3] Tampilkan empty state ketika tidak ada baris
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card py-12 text-center text-sm text-muted-foreground shadow-2xs">
        <Inbox className="h-8 w-8 text-muted-foreground/50" />
        <span>{resolvedEmptyText}</span>
        {emptyAction}
      </div>
    )
  }

  // --- C. Render Desktop Table & Mobile Cards ---
  return (
    <TooltipProvider delayDuration={150}>
      <div data-testid={testId}>
        {/* Desktop Full-Width Fluid Table */}
        <div className="hidden md:block w-full overflow-x-auto rounded-xl border border-border bg-card shadow-2xs">
          <Table className="w-full">
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                {columns.map((col) => (
                  <TableHead
                    key={col.key}
                    className={cn(
                      'text-xs font-semibold uppercase tracking-wider text-muted-foreground',
                      alignClass(col.align),
                      col.className,
                    )}
                  >
                    {col.headerNode ?? col.header}
                  </TableHead>
                ))}
                {hasActions && (
                  <TableHead className="w-28 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {actionsLabel}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const visibleActions = actions.filter((act) => !act.hidden?.(row))
                return (
                  <TableRow
                    key={rowKey(row)}
                    data-testid={isMobile ? undefined : rowTestId?.(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      onRowClick && 'cursor-pointer hover:bg-accent/40',
                      rowClassName?.(row),
                    )}
                  >
                    {columns.map((col) => (
                      <TableCell
                        key={col.key}
                        title={col.title?.(row)}
                        className={cn('text-sm', alignClass(col.align), col.className)}
                      >
                        {col.render(row)}
                      </TableCell>
                    ))}
                    {hasActions && (
                      <TableCell
                        className="text-right"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          {visibleActions.map((act) => {
                            const Icon = act.icon
                            const isDisabled = act.disabled?.(row) ?? false
                            return (
                              <Tooltip key={act.key}>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={isDisabled}
                                    onClick={() => act.onClick(row)}
                                    aria-label={act.label}
                                    className={cn(
                                      'h-8 w-8',
                                      act.destructive
                                        ? 'text-destructive hover:bg-destructive/10 hover:text-destructive'
                                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                                    )}
                                  >
                                    <Icon className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent side="top">{act.label}</TooltipContent>
                              </Tooltip>
                            )
                          })}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        {/* Mobile Stacked Card Layout with Top-Right 3-Dots Action Menu */}
        <div className="space-y-3 md:hidden">
          {rows.map((row) => {
            const visibleActions = actions.filter((act) => !act.hidden?.(row))
            const primaryCol = dataCols[0]
            const secondaryCols = dataCols.slice(1).filter((col) => !col.mobileHidden)

            return (
              <div
                key={rowKey(row)}
                data-testid={isMobile ? rowTestId?.(row) : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'rounded-xl border border-border bg-card p-4 shadow-2xs transition-colors',
                  onRowClick && 'cursor-pointer active:bg-accent/40',
                  rowClassName?.(row),
                )}
              >
                {/* Card Header: Optional Left Checkbox + Primary Title + Top-Right 3-Dots Menu */}
                <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2.5">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    {selectCol && (
                      <div
                        className="shrink-0 pt-0.5"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {selectCol.render(row)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      {primaryCol && (
                        <div className="text-sm font-semibold text-card-foreground">
                          {primaryCol.render(row)}
                        </div>
                      )}
                    </div>
                  </div>

                  {visibleActions.length > 0 && (
                    <div
                      className="-mr-1.5 -mt-1 shrink-0"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground"
                            aria-label={actionsLabel}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          {visibleActions.map((act) => {
                            const Icon = act.icon
                            const isDisabled = act.disabled?.(row) ?? false
                            return (
                              <DropdownMenuItem
                                key={act.key}
                                disabled={isDisabled}
                                onClick={() => act.onClick(row)}
                                className={
                                  act.destructive
                                    ? 'text-destructive focus:text-destructive'
                                    : undefined
                                }
                              >
                                <Icon className="mr-2 h-4 w-4" />
                                {act.label}
                              </DropdownMenuItem>
                            )
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>

                {/* Card Body: Clean Key-Value Rows */}
                {secondaryCols.length > 0 && (
                  <div className="mt-2.5 space-y-1.5 text-xs">
                    {secondaryCols.map((col) => (
                      <div key={col.key} className="flex items-center justify-between gap-3">
                        <span className="shrink-0 text-muted-foreground">{col.header}</span>
                        <div className="min-w-0 truncate text-right">{col.render(row)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </TooltipProvider>
  )
}
