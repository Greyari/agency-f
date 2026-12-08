/**
 * ============================================================================
 * @file CatalogPricesDialog.tsx
 * @description Modal daftar harga bertanggal untuk satu item katalog layanan:
 *              menampilkan harga per klien atau harga umum, rentang tanggal
 *              berlaku (`valid_from` – `valid_to`), serta form modal bersarang
 *              untuk tambah/edit/hapus tarif.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Pengambilan Data: Memuat daftar harga via `GET /service-items/{id}/prices`
 *    saat `item` bernilai non-null.
 * 2. Tampilan Responsif: Menampilkan `<ResponsiveTable>` agar daftar harga tetap
 *    rapi tanpa overflow horizontal di mobile maupun desktop.
 * 3. CRUD Tarif: Membuka modal form bersarang (`formOpen`) dengan validasi
 *    tanggal & pencegahan tumpang tindih periode dari backend (`FieldError`).
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { CURRENCIES, type Currency } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatAmount, formatDate } from '@/lib/format'
import { clientLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import type { ServiceItem, ServiceItemPrice } from '@/types'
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
import { Button } from '@/components/ui/button'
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
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

// Didefinisikan di level modul agar referensi lookup stabil antar-render.
const activeClientLookup = clientLookup(true)

/** Batas rentang tanggal yang diterima API (1900-01-01 s.d. 2999-12-31). */
const DATE_MIN = '1900-01-01'
const DATE_MAX = '2999-12-31'

type PriceForm = {
  clientId: string | null
  currency: Currency
  unitPrice: string
  feePct: string
  discountPct: string
  validFrom: string
  validTo: string
  notes: string
}

const emptyForm: PriceForm = {
  clientId: null,
  currency: 'USD',
  unitPrice: '',
  feePct: '',
  discountPct: '',
  validFrom: '',
  validTo: '',
  notes: '',
}

/** Harga disimpan 2 desimal pada semua mata uang; tampilkan penuh tanpa pembulatan IDR. */
const amount = (value: string | null) => formatAmount(value)

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Modal daftar harga bertanggal untuk satu item katalog layanan.
 */
export default function CatalogPricesDialog({
  item,
  onClose,
  canManage,
  canSeeFee,
}: {
  item: ServiceItem | null
  onClose: () => void
  canManage: boolean
  canSeeFee: boolean
}) {
  // --- A. State & Query Daftar Harga ---
  const { t } = useTranslation()
  const qc = useQueryClient()
  const costPlus = item?.pricing_type === 'cost_plus_percent'
  const showFee = costPlus && canSeeFee
  const showUnitPrice = !!item && item.pricing_type !== 'cost_plus_percent' && item.pricing_type !== 'ad_hoc'
  const unitPriceRequired = item?.pricing_type === 'fixed_unit'

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ServiceItemPrice | null>(null)
  const [form, setForm] = useState<PriceForm>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<ServiceItemPrice | null>(null)
  const dirty = useDirty(formOpen, form)

  // [Tahap 1] Muat harga item di bawah prefix ['service-items'] agar hitungan harga ikut segar saat invalidasi
  const { data: prices = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['service-items', item?.id, 'prices'],
    enabled: !!item,
    queryFn: async () =>
      (await api.get<{ data: ServiceItemPrice[] }>(`/service-items/${item!.id}/prices`)).data.data,
  })

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['service-items'] })
  }

  // --- B. Mutasi CRUD & Handler Form ---
  // [Tahap 2] Simpan tarif baru atau perubahan tarif yang ada
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        clientId: form.clientId,
        currency: form.currency,
        discountPct: form.discountPct === '' ? null : form.discountPct,
        validFrom: form.validFrom,
        validTo: form.validTo === '' ? null : form.validTo,
        notes: form.notes.trim() === '' ? null : form.notes.trim(),
      }
      if (showUnitPrice) {
        body.unitPrice = form.unitPrice === '' ? null : form.unitPrice
      } else if (canSeeFee || form.feePct !== '') {
        // Tanpa `costs.view` nilai fee tidak terlihat; jangan kirim string kosong yang akan menghapus fee.
        body.feePct = form.feePct === '' ? null : form.feePct
      }
      return editing
        ? api.put(`/service-item-prices/${editing.id}`, body)
        : api.post(`/service-items/${item!.id}/prices`, body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setFormOpen(false)
      invalidate()
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  // [Tahap 3] Hapus baris tarif
  const remove = useMutation({
    mutationFn: (price: ServiceItemPrice) => api.delete(`/service-item-prices/${price.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setFieldErrors({})
    setFormOpen(true)
  }

  const openEdit = (p: ServiceItemPrice) => {
    setEditing(p)
    setFieldErrors({})
    setForm({
      clientId: p.client_id,
      currency: p.currency,
      unitPrice: p.unit_price ?? '',
      feePct: p.fee_pct ?? '',
      discountPct: p.discount_pct ?? '',
      validFrom: p.valid_from,
      validTo: p.valid_to ?? '',
      notes: p.notes ?? '',
    })
    setFormOpen(true)
  }

  // Konfigurasi kolom & aksi untuk ResponsiveTable
  const columns: TableColumn<ServiceItemPrice>[] = [
    {
      key: 'client',
      header: t('reference.catalog.client'),
      render: (p) => (
        <span className="font-medium">
          {p.client?.name ?? t('reference.catalog.generalPrice')}
        </span>
      ),
    },
    {
      key: 'currency',
      header: t('reference.catalog.currency'),
      render: (p) => p.currency,
    },
    ...(showUnitPrice
      ? [
          {
            key: 'unitPrice',
            header: t('reference.catalog.unitPrice'),
            align: 'right' as const,
            render: (p: ServiceItemPrice) => (
              <span className="font-semibold tabular-nums">{amount(p.unit_price)}</span>
            ),
          } satisfies TableColumn<ServiceItemPrice>,
        ]
      : []),
    ...(showFee
      ? [
          {
            key: 'feePct',
            header: t('reference.catalog.feePct'),
            headerNode: (
              <>
                {t('reference.catalog.feePct')}
                <span className="block text-[11px] font-normal normal-case tracking-normal whitespace-nowrap text-muted-foreground">
                  {t('reference.catalog.feeHint')}
                </span>
              </>
            ),
            align: 'right' as const,
            render: (p: ServiceItemPrice) => (
              <span className="tabular-nums">{p.fee_pct == null ? '—' : `${p.fee_pct}%`}</span>
            ),
          } satisfies TableColumn<ServiceItemPrice>,
        ]
      : []),
    {
      key: 'discountPct',
      header: t('reference.catalog.discountPct'),
      align: 'right',
      render: (p) => (
        <span className="tabular-nums">{p.discount_pct == null ? '—' : `${p.discount_pct}%`}</span>
      ),
    },
    {
      key: 'validFrom',
      header: t('reference.catalog.validFrom'),
      className: 'whitespace-nowrap',
      render: (p) => (
        <span className="font-mono text-xs tabular-nums">{formatDate(p.valid_from)}</span>
      ),
    },
    {
      key: 'validTo',
      header: t('reference.catalog.validTo'),
      className: 'whitespace-nowrap',
      render: (p) => (
        <span className="font-mono text-xs tabular-nums">
          {p.valid_to ? formatDate(p.valid_to) : t('reference.catalog.noEnd')}
        </span>
      ),
    },
    {
      key: 'notes',
      header: t('common.notes'),
      className: 'max-w-48 truncate',
      title: (p) => p.notes ?? undefined,
      render: (p) => p.notes ?? '—',
    },
  ]

  const actions: RowAction<ServiceItemPrice>[] = canManage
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
    <>
      <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              {item ? t('reference.catalog.pricesTitle', { code: item.code, name: item.name }) : ''}
            </DialogTitle>
            <DialogDescription>
              {item ? t(`reference.catalog.pricingType.${item.pricing_type}`) : ''}
            </DialogDescription>
          </DialogHeader>

          {canManage && (
            <div className="flex justify-end">
              <Button size="sm" className="rounded-full gap-1.5" onClick={openCreate}>
                <Plus className="size-4" />
                {t('reference.catalog.addPrice')}
              </Button>
            </div>
          )}

          <ResponsiveTable<ServiceItemPrice>
            rows={prices}
            rowKey={(p) => p.id}
            columns={columns}
            actions={actions}
            isLoading={isLoading}
            isError={isError}
            onRetry={() => void refetch()}
            emptyText={t('reference.catalog.noPrices')}
          />

          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Tambah / Edit Harga (Bertumpuk di atas modal daftar harga) */}
      <Dialog open={formOpen} onOpenChange={setFormOpen} dirty={dirty}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('reference.catalog.editPrice') : t('reference.catalog.addPrice')}
            </DialogTitle>
            <DialogDescription>{item ? `${item.code} · ${item.name}` : ''}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            {fieldErrors.item && <FieldError message={fieldErrors.item} />}

            <div className="grid gap-2">
              <Label>{t('reference.catalog.client')}</Label>
              <SearchableSelect
                {...activeClientLookup}
                aria-label={t('reference.catalog.client')}
                aria-invalid={!!fieldErrors.clientId}
                placeholder={t('reference.catalog.generalPricePlaceholder')}
                clearable
                value={form.clientId}
                onChange={(v) => setForm((f) => ({ ...f, clientId: v }))}
              />
              <FieldError message={fieldErrors.clientId} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="price-currency">{t('reference.catalog.currency')} *</Label>
                <Select
                  value={form.currency}
                  onValueChange={(v) => setForm((f) => ({ ...f, currency: v as Currency }))}
                >
                  <SelectTrigger id="price-currency" aria-invalid={!!fieldErrors.currency}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError message={fieldErrors.currency} />
              </div>

              {showUnitPrice ? (
                <div className="grid gap-2">
                  <Label htmlFor="price-unit-price">
                    {t('reference.catalog.unitPrice')}
                    {unitPriceRequired ? ' *' : ''}
                  </Label>
                  <Input
                    id="price-unit-price"
                    type="number"
                    required={unitPriceRequired}
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    aria-invalid={!!fieldErrors.unitPrice}
                    value={form.unitPrice}
                    onChange={(e) => setForm((f) => ({ ...f, unitPrice: e.target.value }))}
                  />
                  <FieldError message={fieldErrors.unitPrice} />
                </div>
              ) : (
                <div className="grid gap-2">
                  <Label htmlFor="price-fee-pct">{t('reference.catalog.feePct')}</Label>
                  <Input
                    id="price-fee-pct"
                    type="number"
                    min={0}
                    max={999.99}
                    step="0.01"
                    inputMode="decimal"
                    aria-invalid={!!fieldErrors.feePct}
                    value={form.feePct}
                    onChange={(e) => setForm((f) => ({ ...f, feePct: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">
                    {canSeeFee || !editing
                      ? t('reference.catalog.feeHint')
                      : t('reference.catalog.defaultFeeKeep')}
                  </p>
                  <FieldError message={fieldErrors.feePct} />
                </div>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="price-discount-pct">{t('reference.catalog.discountPct')}</Label>
              <Input
                id="price-discount-pct"
                type="number"
                min={0}
                max={100}
                step="0.01"
                inputMode="decimal"
                placeholder={t('reference.catalog.discountHint')}
                aria-invalid={!!fieldErrors.discountPct}
                value={form.discountPct}
                onChange={(e) => setForm((f) => ({ ...f, discountPct: e.target.value }))}
              />
              <FieldError message={fieldErrors.discountPct} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="price-valid-from">{t('reference.catalog.validFrom')} *</Label>
                <Input
                  id="price-valid-from"
                  type="date"
                  required
                  min={DATE_MIN}
                  max={form.validTo || DATE_MAX}
                  aria-invalid={!!fieldErrors.validFrom}
                  value={form.validFrom}
                  onChange={(e) => setForm((f) => ({ ...f, validFrom: e.target.value }))}
                />
                <FieldError message={fieldErrors.validFrom} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="price-valid-to">{t('reference.catalog.validTo')}</Label>
                <Input
                  id="price-valid-to"
                  type="date"
                  min={form.validFrom || DATE_MIN}
                  max={DATE_MAX}
                  aria-invalid={!!fieldErrors.validTo}
                  value={form.validTo}
                  onChange={(e) => setForm((f) => ({ ...f, validTo: e.target.value }))}
                />
                <FieldError message={fieldErrors.validTo} />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="price-notes">{t('common.notes')}</Label>
              <Textarea
                id="price-notes"
                rows={2}
                maxLength={1000}
                aria-invalid={!!fieldErrors.notes}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
              <FieldError message={fieldErrors.notes} />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setFormOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" className="rounded-full" disabled={save.isPending || !form.validFrom}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Harga */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('reference.catalog.confirmDeletePriceBody')}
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
    </>
  )
}
