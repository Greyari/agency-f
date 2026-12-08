/**
 * ============================================================================
 * @file CatalogPage.tsx
 * @description Halaman katalog layanan (`service_items`): daftar item tarif dengan
 *              filter pencarian, kategori, status aktif, pengelolaan item CRUD,
 *              serta pembukaan modal daftar harga bertanggal (`CatalogPricesDialog`).
 *
 * ALUR KERJA (CODE FLOW):
 * 1. State & Hak Akses: Memeriksa izin `catalog.manage` (tulis) dan
 *    `costs.view` (melihat kolom biaya/fee default).
 * 2. Pengambilan Data: Memuat daftar item via `GET /service-items` serta opsi
 *    kategori via `GET /invoice-line-categories`.
 * 3. CRUD & Harga: Menangani modal tambah/edit item, dialog konfirmasi hapus,
 *    serta modal `CatalogPricesDialog` saat tombol jumlah harga diklik.
 * ============================================================================
 */

import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Download, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { downloadFile } from '@/lib/download'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { InvoiceLineCategory, ServiceItem, ServicePricingType } from '@/types'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import CatalogPricesDialog from './CatalogPricesDialog'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

const PRICING_TYPES: ServicePricingType[] = [
  'fixed_unit',
  'cost_plus_percent',
  'ad_hoc',
  'gt_block_rate',
  'fixed_plus_gt_min',
  'tiered_gt_flat',
  'tiered_gt_hourly',
]

/**
 * Struktur state form tambah/edit item katalog layanan.
 */
type Form = {
  categoryId: string
  code: string
  name: string
  pricingType: ServicePricingType
  unit: string
  defaultFeePct: string
  isActive: boolean
}

const emptyForm: Form = {
  categoryId: '',
  code: '',
  name: '',
  pricingType: 'fixed_unit',
  unit: '',
  defaultFeePct: '',
  isActive: true,
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Katalog layanan yang dapat dibaca semua peran; modifikasi butuh `catalog.manage` dan kolom fee butuh `costs.view`.
 */
export default function CatalogPage() {
  // --- A. State, Filter & Hak Akses ---
  const { t } = useTranslation()
  const qc = useQueryClient()
  const canManage = useCan('catalog.manage')
  const canSeeFee = useCan('costs.view')

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [activeOnly, setActiveOnly] = useState(false)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ServiceItem | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<ServiceItem | null>(null)
  const [pricesFor, setPricesFor] = useState<ServiceItem | null>(null)
  const [quotationBusy, setQuotationBusy] = useState(false)
  const dirty = useDirty(dialogOpen, form)

  const downloadQuotation = async () => {
    setQuotationBusy(true)
    try {
      await downloadFile('/quotation/pdf', 'AST-General-Quotation.pdf')
    } catch {
      toast.error(t('reference.catalog.quotationFailed'))
    } finally {
      setQuotationBusy(false)
    }
  }

  // --- B. Pengambilan Data & Mutasi CRUD ---
  // [Tahap 1] Muat daftar item layanan & kategori
  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['service-items', { search: debouncedSearch, categoryId: categoryFilter, activeOnly }],
    queryFn: async () =>
      (
        await api.get<{ data: ServiceItem[] }>('/service-items', {
          params: {
            search: debouncedSearch || undefined,
            categoryId: categoryFilter === 'all' ? undefined : categoryFilter,
            activeOnly: activeOnly || undefined,
          },
        })
      ).data.data,
    placeholderData: keepPreviousData,
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['invoice-line-categories'],
    queryFn: async () =>
      (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data.data,
  })

  const costPlus = form.pricingType === 'cost_plus_percent'
  // Peran dengan `catalog.manage` tanpa `costs.view` tidak menerima fee; jangan wajibkan atau kirim kosong saat edit.
  const feeIsHidden = !canSeeFee && editing?.pricing_type === 'cost_plus_percent'
  // Item yang sudah punya harga tidak boleh mengubah `pricingType` di backend.
  const typeLocked = !!editing && editing.prices_count > 0

  // [Tahap 2] Simpan pembuatan atau pembaruan item katalog
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        categoryId: form.categoryId,
        name: form.name,
        pricingType: form.pricingType,
        unit: form.unit.trim() === '' ? null : form.unit,
        isActive: form.isActive,
      }
      if (!editing) body.code = form.code
      // Hanya kirim `defaultFeePct` untuk tipe cost-plus agar tipe lain tidak ditolak API.
      if (costPlus && (!feeIsHidden || form.defaultFeePct !== '')) {
        body.defaultFeePct = form.defaultFeePct === '' ? null : form.defaultFeePct
      }
      return editing ? api.put(`/service-items/${editing.id}`, body) : api.post('/service-items', body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDialogOpen(false)
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  // [Tahap 3] Hapus item katalog setelah konfirmasi
  const remove = useMutation({
    mutationFn: (item: ServiceItem) => api.delete(`/service-items/${item.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setFieldErrors({})
    setDialogOpen(true)
  }

  const openEdit = (item: ServiceItem) => {
    setEditing(item)
    setFieldErrors({})
    setForm({
      categoryId: item.category_id,
      code: item.code,
      name: item.name,
      pricingType: item.pricing_type,
      unit: item.unit ?? '',
      defaultFeePct: item.default_fee_pct ?? '',
      isActive: item.is_active,
    })
    setDialogOpen(true)
  }

  // Konfigurasi kolom & aksi untuk ResponsiveTable
  const columns: TableColumn<ServiceItem>[] = [
    {
      key: 'code',
      header: t('reference.catalog.code'),
      className: 'whitespace-nowrap',
      render: (item) => (
        <span className="font-mono text-xs font-semibold text-gold-text">{item.code}</span>
      ),
    },
    {
      key: 'name',
      header: t('common.name'),
      render: (item) => <span className="font-medium">{item.name}</span>,
    },
    {
      key: 'category',
      header: t('reference.catalog.category'),
      render: (item) => item.category?.name ?? '—',
    },
    {
      key: 'pricingType',
      header: t('reference.catalog.pricingTypeLabel'),
      render: (item) => t(`reference.catalog.pricingType.${item.pricing_type}`),
    },
    {
      key: 'unit',
      header: t('reference.catalog.unit'),
      render: (item) => item.unit ?? '—',
    },
    ...(canSeeFee
      ? [
          {
            key: 'defaultFee',
            header: t('reference.catalog.defaultFee'),
            align: 'right' as const,
            render: (item: ServiceItem) => (
              <span className="tabular-nums">
                {item.default_fee_pct == null ? '—' : `${item.default_fee_pct}%`}
              </span>
            ),
          } satisfies TableColumn<ServiceItem>,
        ]
      : []),
    {
      key: 'prices',
      header: t('reference.catalog.prices'),
      align: 'center',
      render: (item) =>
        item.pricing_type === 'ad_hoc' ? (
          '—'
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="h-7 min-w-9 rounded-full px-2.5 tabular-nums"
            aria-label={t('reference.catalog.pricesOf', { code: item.code })}
            onClick={(e) => {
              e.stopPropagation()
              setPricesFor(item)
            }}
          >
            {item.prices_count}
          </Button>
        ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (item) => (
        <Badge variant={item.is_active ? 'secondary' : 'outline'}>
          {item.is_active ? t('common.active') : t('common.inactive')}
        </Badge>
      ),
    },
  ]

  const actions: RowAction<ServiceItem>[] = canManage
    ? [
        {
          key: 'edit',
          label: t('common.edit'),
          icon: Pencil,
          onClick: openEdit,
        },
        {
          key: 'delete',
          label: t('common.delete'),
          icon: Trash2,
          destructive: true,
          onClick: setDeleteTarget,
        },
      ]
    : []

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-5">
      {/* Header Halaman */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('reference.serviceItems')}</h1>
          <p className="text-sm text-muted-foreground">{t('reference.catalog.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 rounded-full px-4 gap-1.5"
            disabled={quotationBusy}
            onClick={() => void downloadQuotation()}
          >
            <Download className="size-4" />
            {quotationBusy ? t('invoices.downloading') : t('reference.catalog.downloadQuotation')}
          </Button>
          {canManage && (
            <Button
              size="sm"
              className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
              onClick={openCreate}
            >
              <Plus className="size-4" />
              {t('reference.catalog.addItem')}
            </Button>
          )}
        </div>
      </div>

      {/* Bar Filter & Pencarian */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-9 rounded-full"
              placeholder={t('common.search')}
              aria-label={t('common.search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger
              className="w-full sm:w-56 rounded-full"
              aria-label={t('reference.catalog.category')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('reference.catalog.allCategories')}</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={activeOnly} onCheckedChange={(v) => setActiveOnly(v === true)} />
            {t('reference.catalog.activeOnly')}
          </label>
        </div>

        {!isLoading && !isError && (
          <div className="text-xs text-muted-foreground tabular-nums">
            {t('common.total', { count: rows.length })}
          </div>
        )}
      </div>

      {/* Tabel Data Responsif */}
      <ResponsiveTable<ServiceItem>
        rows={rows}
        rowKey={(item) => item.id}
        columns={columns}
        actions={actions}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        emptyText={t('reference.catalog.noItems')}
      />

      {/* Modal Tambah / Edit Item Katalog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('reference.catalog.editItem') : t('reference.catalog.addItem')}
            </DialogTitle>
            <DialogDescription>{t('reference.catalog.subtitle')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="item-category">{t('reference.catalog.category')} *</Label>
              <Select
                value={form.categoryId || undefined}
                onValueChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}
              >
                <SelectTrigger id="item-category" aria-invalid={!!fieldErrors.categoryId}>
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={fieldErrors.categoryId} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="item-code">{t('reference.catalog.code')} *</Label>
                <Input
                  id="item-code"
                  required
                  maxLength={50}
                  readOnly={!!editing}
                  className={editing ? 'bg-muted font-mono' : 'font-mono'}
                  aria-invalid={!!fieldErrors.code}
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                />
                {editing && (
                  <p className="text-xs text-muted-foreground">
                    {t('reference.catalog.codeLocked')}
                  </p>
                )}
                <FieldError message={fieldErrors.code} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="item-unit">{t('reference.catalog.unit')}</Label>
                <Input
                  id="item-unit"
                  maxLength={50}
                  aria-invalid={!!fieldErrors.unit}
                  value={form.unit}
                  onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                />
                <FieldError message={fieldErrors.unit} />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="item-name">{t('common.name')} *</Label>
              <Input
                id="item-name"
                required
                maxLength={255}
                aria-invalid={!!fieldErrors.name}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <FieldError message={fieldErrors.name} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="item-pricing-type">
                {t('reference.catalog.pricingTypeLabel')} *
              </Label>
              <Select
                value={form.pricingType}
                disabled={typeLocked}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, pricingType: v as ServicePricingType }))
                }
              >
                <SelectTrigger
                  id="item-pricing-type"
                  aria-invalid={!!fieldErrors.pricingType}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRICING_TYPES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {t(`reference.catalog.pricingType.${p}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {typeLocked && (
                <p className="text-xs text-muted-foreground">
                  {t('reference.catalog.pricingTypeLocked')}
                </p>
              )}
              <FieldError message={fieldErrors.pricingType} />
            </div>

            {costPlus && (
              <div className="grid gap-2">
                <Label htmlFor="item-default-fee">
                  {t('reference.catalog.defaultFee')}
                  {feeIsHidden ? '' : ' *'}
                </Label>
                <Input
                  id="item-default-fee"
                  type="number"
                  required={!feeIsHidden}
                  min={0}
                  max={999.99}
                  step="0.01"
                  inputMode="decimal"
                  aria-invalid={!!fieldErrors.defaultFeePct}
                  value={form.defaultFeePct}
                  onChange={(e) => setForm((f) => ({ ...f, defaultFeePct: e.target.value }))}
                />
                {feeIsHidden && (
                  <p className="text-xs text-muted-foreground">
                    {t('reference.catalog.defaultFeeKeep')}
                  </p>
                )}
                <FieldError message={fieldErrors.defaultFeePct} />
              </div>
            )}

            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={form.isActive}
                onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v === true }))}
              />
              {t('common.active')}
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setDialogOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                className="rounded-full"
                disabled={
                  save.isPending || !form.categoryId || !form.name.trim() || !form.code.trim()
                }
              >
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Harga Bertanggal Item */}
      <CatalogPricesDialog
        item={pricesFor}
        onClose={() => setPricesFor(null)}
        canManage={canManage}
        canSeeFee={canSeeFee}
      />

      {/* Dialog Konfirmasi Hapus Item */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('reference.catalog.confirmDeleteItemBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
