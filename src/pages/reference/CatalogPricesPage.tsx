/**
 * ============================================================================
 * @file CatalogPricesPage.tsx
 * @description Halaman penuh aturan harga bertanggal untuk satu item katalog
 *              layanan (`/reference/catalog/:itemId/prices`). Menggantikan modal
 *              daftar harga dengan `<PageHeader>` breadcrumb, kartu ringkasan item,
 *              `<ResponsiveTable>` tarif per klien/umum, serta dialog tambah/edit/hapus.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Pengambilan Data: Memuat detail item katalog via `GET /service-items?ids[]={itemId}`
 *    dan daftar harganya via `GET /service-items/{itemId}/prices`.
 * 2. Tampilan Ringkasan & Tabel: Menampilkan metadata item (kode, kategori,
 *    tipe tarif, satuan, fee default) dan `<ResponsiveTable>` daftar harga.
 * 3. CRUD Harga: Mengelola tambah/ubah tarif melalui dialog terfokus (dengan
 *    dukungan `unitPrice`, `feePct`, `discountPct`, dan validasi tumpang tindih).
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { CURRENCIES, type Currency } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatAmount, formatDate } from '@/lib/format'
import { clientLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { ServiceItem, ServiceItemPrice } from '@/types'
import PageHeader from '@/components/PageHeader'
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import NotFoundPage from '@/pages/errors/NotFoundPage'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

const activeClientLookup = clientLookup(true)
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

const amount = (value: string | null) => formatAmount(value)

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman aturan harga bertanggal untuk satu item katalog layanan.
 */
export default function CatalogPricesPage() {
  // --- A. Parameter, Hak Akses & State ---
  const { t } = useTranslation()
  const { itemId = '' } = useParams<{ itemId: string }>()
  const qc = useQueryClient()
  const canManage = useCan('catalog.manage')
  const canSeeFee = useCan('costs.view')

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ServiceItemPrice | null>(null)
  const [form, setForm] = useState<PriceForm>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<ServiceItemPrice | null>(null)
  const dirty = useDirty(formOpen, form)

  // --- B. Pengambilan Data Item & Tarif ---
  // [Tahap 1] Muat metadata item katalog target
  const itemQuery = useQuery({
    queryKey: ['service-items', 'detail', itemId],
    enabled: !!itemId,
    queryFn: async () =>
      (await api.get<{ data: ServiceItem[] }>('/service-items', { params: { ids: [itemId] } })).data
        .data[0] ?? null,
  })

  // [Tahap 2] Muat daftar harga bertanggal milik item ini
  const pricesQuery = useQuery({
    queryKey: ['service-items', itemId, 'prices'],
    enabled: !!itemId,
    queryFn: async () =>
      (await api.get<{ data: ServiceItemPrice[] }>(`/service-items/${itemId}/prices`)).data.data,
  })

  const item = itemQuery.data ?? null
  const prices = pricesQuery.data ?? []

  const costPlus = item?.pricing_type === 'cost_plus_percent'
  const showFee = costPlus && canSeeFee
  const showUnitPrice =
    !!item && item.pricing_type !== 'cost_plus_percent' && item.pricing_type !== 'ad_hoc'
  const unitPriceRequired = item?.pricing_type === 'fixed_unit'

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['service-items'] })
  }

  // [Tahap 3] Mutasi simpan & hapus tarif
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
        body.feePct = form.feePct === '' ? null : form.feePct
      }
      return editing
        ? api.put(`/service-item-prices/${editing.id}`, body)
        : api.post(`/service-items/${itemId}/prices`, body)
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

  const remove = useMutation({
    mutationFn: (price: ServiceItemPrice) => api.delete(`/service-item-prices/${price.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  if (!itemQuery.isLoading && !itemQuery.isError && !item) {
    return <NotFoundPage />
  }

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
      render: (p) => <span className="font-mono text-xs">{p.currency}</span>,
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
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: t('reference.serviceItems'), to: '/reference/service-items' },
          {
            label: item ? `${item.name} (${item.code})` : '…',
            to: '/reference/service-items',
          },
          { label: t('reference.catalog.pricingRules') },
        ]}
        backTo="/reference/service-items"
        title={item ? `${item.code} · ${item.name}` : t('reference.catalog.pricingRules')}
        subtitle={item ? t(`reference.catalog.pricingType.${item.pricing_type}`) : undefined}
        badge={
          item ? (
            <div className="flex flex-wrap items-center gap-2">
              {item.quotation_section && (
                <Badge variant="outline" className="font-mono text-xs">
                  {t(`reference.catalog.sectionsShort.${item.quotation_section}`)}
                </Badge>
              )}
              <Badge variant={item.is_active ? 'secondary' : 'outline'}>
                {item.is_active ? t('common.active') : t('common.inactive')}
              </Badge>
            </div>
          ) : undefined
        }
        actions={
          canManage && item && item.pricing_type !== 'ad_hoc' ? (
            <Button
              size="sm"
              className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
              onClick={openCreate}
            >
              <Plus className="size-4" />
              {t('reference.catalog.addPrice')}
            </Button>
          ) : undefined
        }
      />

      {/* Ringkasan Item Katalog */}
      {itemQuery.isLoading ? (
        <Skeleton className="h-24 w-full rounded-2xl" />
      ) : (
        item && (
          <Card className="rounded-2xl shadow-2xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">
                {t('reference.catalog.itemSummary')}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <div>
                <div className="text-xs text-muted-foreground">{t('reference.catalog.code')}</div>
                <div className="font-mono font-semibold text-foreground">{item.code}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">
                  {t('reference.catalog.category')}
                </div>
                <div className="font-medium">{item.category?.name ?? '—'}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t('reference.catalog.unit')}</div>
                <div className="font-medium">{item.unit ?? '—'}</div>
              </div>
              {canSeeFee && costPlus && (
                <div>
                  <div className="text-xs text-muted-foreground">
                    {t('reference.catalog.defaultFee')}
                  </div>
                  <div className="font-medium tabular-nums">
                    {item.default_fee_pct == null ? '—' : `${item.default_fee_pct}%`}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )
      )}

      {/* Tabel Aturan Harga */}
      <ResponsiveTable<ServiceItemPrice>
        rows={prices}
        rowKey={(p) => p.id}
        columns={columns}
        actions={actions}
        isLoading={pricesQuery.isLoading}
        isError={pricesQuery.isError}
        onRetry={() => void pricesQuery.refetch()}
        emptyText={t('reference.catalog.noPrices')}
      />

      {/* Modal Tambah / Edit Tarif */}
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

      {/* Dialog Konfirmasi Hapus Tarif */}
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
    </div>
  )
}
