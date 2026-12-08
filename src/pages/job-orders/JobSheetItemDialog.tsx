/**
 * ============================================================================
 * @file JobSheetItemDialog.tsx
 * @description Modal formulir Tambah dan Ubah Item Job Sheet dengan pemisahan
 *              hak akses field pekerjaan (`canAdd`) vs field harga (`canPrice`),
 *              lookup harga katalog otomatis (`price-quote`), serta permintaan
 *              alasan perubahan harga (`priceOverrideReason`).
 *
 * ALUR KERJA (JOB SHEET ITEM FORM FLOW):
 * 1. Menginisialisasi state form dari `item` (null untuk mode Tambah, objek untuk Edit).
 * 2. Jika item katalog dipilih saat menambah, mengambil kutipan harga via
 *    `GET /service-items/{id}/price-quote`.
 * 3. Menghitung diff field pekerjaan (`workBody`) dan harga (`priceKeys`) agar
 *    hanya grup field yang diizinkan dan berubah yang dikirim ke API.
 * 4. Jika API mengembalikan 422 untuk `priceOverrideReason`, memunculkan kotak
 *    alasan wajib di luar toggle Lanjutan sebelum pengiriman ulang.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatAmount } from '@/lib/format'
import { categoryToOption, seenServiceItem, serviceItemLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import type {
  InvoiceLineCategory,
  JobOrderItem,
  JobOrderItemSource,
  PriceQuote,
  ServicePricingType,
} from '@/types'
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
// 1. DEFINISI TIPE DATA, KONSTANTA & HELPERS (TYPES & PRICING DIFF)
// ============================================================================

// Module-level so the option source keeps one identity across renders (same as the other pages).
const catalogLookup = serviceItemLookup()

/** The API accepts service dates from 1900-01-01 to 2999-12-31; the same bounds stop a five-digit year typed into the picker. */
const DATE_MIN = '1900-01-01'
const DATE_MAX = '2999-12-31'
const MAX_AMOUNT = 9999999999999.99
const SOURCES: JobOrderItemSource[] = ['by_request', 'contract']

type Form = {
  serviceItemId: string | null
  description: string
  categoryId: string
  source: JobOrderItemSource
  serviceDate: string
  qty: string
  unitPrice: string
  cost: string
  feePct: string
  billingAmount: string
  /** Fixed-unit and cost-plus items: the amount to bill is typed by hand instead of calculated. */
  billDifferent: boolean
}

/** "2.500" -> "2.5", "1.000" -> "1": what a person would type, so an untouched quantity does not count as a change. */
const trimZeros = (value: string) =>
  value.includes('.') ? value.replace(/\.?0+$/, '') : value

/** An input value as the API wants it: empty means null, anything else is sent as typed. */
const val = (value: string): string | null => (value.trim() === '' ? null : value.trim())

/**
 * Membangun state form awal dari item yang ada (atau nilai default untuk tambah item).
 */
function initialForm(item: JobOrderItem | null): Form {
  if (!item) {
    return {
      serviceItemId: null,
      description: '',
      categoryId: '',
      source: 'by_request',
      serviceDate: format(new Date(), 'yyyy-MM-dd'),
      qty: '1',
      unitPrice: '',
      cost: '',
      feePct: '',
      billingAmount: '',
      billDifferent: false,
    }
  }
  const computable = (item.service_item?.pricing_type ?? 'ad_hoc') !== 'ad_hoc'
  return {
    serviceItemId: item.service_item_id,
    description: item.description,
    categoryId: item.category_id,
    source: item.source,
    serviceDate: item.service_date,
    qty: trimZeros(item.qty),
    unitPrice: item.unit_price ?? '',
    // Absent without costs.view: an untouched empty field then means "keep", never "clear".
    cost: item.cost ?? '',
    feePct: item.fee_pct ?? '',
    // A calculated amount is not shown in the field: only a typed one is.
    billingAmount:
      computable && !item.billing_overridden ? '' : (item.billing_amount ?? ''),
    billDifferent: computable && item.billing_overridden,
  }
}

/**
 * The keys of the price group this form changes, for an item that behaves as `type`.
 * Only changed keys travel: the API answers 403 to a key of a group the caller does not hold,
 * and a stale billing amount would count as an override.
 */
function priceKeys(
  type: ServicePricingType,
  form: Form,
  initial: Form,
): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  const differs = (a: string, b: string) => val(a) !== val(b)

  if (type !== 'cost_plus_percent' && differs(form.unitPrice, initial.unitPrice)) {
    body.unitPrice = val(form.unitPrice)
  }
  // Every type takes a cost (profit per category sums the cost of every item), a free-form one included.
  if (differs(form.cost, initial.cost)) body.cost = val(form.cost)
  // A cost-plus item always has a fee: clearing it is not a change the API accepts, so an empty field is "no change".
  if (
    type === 'cost_plus_percent' &&
    val(form.feePct) !== null &&
    differs(form.feePct, initial.feePct)
  ) {
    body.feePct = val(form.feePct)
  }

  if (type === 'ad_hoc') {
    if (differs(form.billingAmount, initial.billingAmount)) {
      body.billingAmount = val(form.billingAmount)
    }
  } else {
    // null = "calculate it again".
    const typed = (f: Form) => (f.billDifferent ? val(f.billingAmount) : null)
    if (typed(form) !== typed(initial)) body.billingAmount = typed(form)
  }
  return body
}

/**
 * Menyusun ringkasan kutipan harga katalog sesuai tipe harga layanan.
 */
function quoteText(
  t: ReturnType<typeof useTranslation>['t'],
  quote: PriceQuote,
  currency: string,
): string {
  const source = t(`jobSheet.priceSource.${quote.source}`)
  if (quote.pricing_type === 'ad_hoc') return t('jobSheet.quote.adHoc')
  if (quote.pricing_type === 'cost_plus_percent') {
    return quote.fee_pct != null
      ? t('jobSheet.quote.costPlusFee', { fee: formatAmount(quote.fee_pct), source })
      : t('jobSheet.quote.costPlus')
  }
  if (quote.unit_price == null) return t('jobSheet.quote.none')
  return t('jobSheet.quote.fixed', {
    source,
    price: `${currency} ${formatAmount(quote.unit_price)}`,
    unit: quote.unit ? ` (${quote.unit})` : '',
  })
}

// ============================================================================
// 2. KOMPONEN UTAMA (JOB SHEET ITEM DIALOG)
// ============================================================================

/**
 * Add a job sheet item (`item` = null) or edit one. The work fields need `canAdd`;
 * the price fields need `canPrice`. A group the caller does not hold is not shown
 * and never sent.
 */
export default function JobSheetItemDialog({
  jobOrder,
  item,
  canAdd,
  canPrice,
  canSeeCost,
  onClose,
  onSaved,
}: {
  jobOrder: { id: string; currency: string }
  item: JobOrderItem | null
  canAdd: boolean
  canPrice: boolean
  canSeeCost: boolean
  onClose: () => void
  onSaved: () => void
}) {
  // --- A. State & Lookup Katalog ---
  const { t } = useTranslation()
  const adding = item === null
  const showWork = adding || canAdd

  const [initial] = useState(() => initialForm(item))
  const [form, setForm] = useState<Form>(initial)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [advanced, setAdvanced] = useState(false)
  // Set when the API asked for a reason (422 on priceOverrideReason): the message to show above the reason field.
  const [reasonPrompt, setReasonPrompt] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const dirty = useDirty(true, { form, reason })

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  const catalogItem = adding ? seenServiceItem(form.serviceItemId) : item.service_item
  const type: ServicePricingType = catalogItem?.pricing_type ?? 'ad_hoc'
  const computable = type !== 'ad_hoc'

  // [Tahap 1] Muat daftar kategori invoice line bila field pekerjaan aktif
  const {
    data: categories = [],
    isLoading: categoriesLoading,
    isError: categoriesError,
    refetch: refetchCategories,
  } = useQuery({
    queryKey: ['invoice-line-categories'],
    enabled: showWork,
    queryFn: async () =>
      (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data
        .data,
  })
  const categoryOptions = useMemo(() => categories.map(categoryToOption), [categories])

  // [Tahap 2] Ambil kutipan harga otomatis ketika item katalog & tanggal valid dipilih
  const quoteReady =
    adding &&
    !!form.serviceItemId &&
    /^\d{4}-\d{2}-\d{2}$/.test(form.serviceDate) &&
    form.serviceDate >= DATE_MIN &&
    form.serviceDate <= DATE_MAX

  const quote = useQuery({
    queryKey: ['service-items', 'quote', form.serviceItemId, jobOrder.id, form.serviceDate],
    enabled: quoteReady,
    queryFn: async () =>
      (
        await api.get<{ data: PriceQuote }>(
          `/service-items/${form.serviceItemId}/price-quote`,
          { params: { job_order_id: jobOrder.id, service_date: form.serviceDate } },
        )
      ).data.data,
  })

  // --- B. Logika Form & Penyimpanan ---
  const pickItem = (id: string | null) => {
    const next = seenServiceItem(id)
    const prev = seenServiceItem(form.serviceItemId)
    setForm((f) => ({
      ...f,
      serviceItemId: id,
      // Fill from the item unless the person already wrote their own.
      description:
        next && (f.description.trim() === '' || f.description === prev?.name)
          ? next.name
          : f.description,
      categoryId:
        next && (f.categoryId === '' || f.categoryId === prev?.category_id)
          ? next.category_id
          : f.categoryId,
      // The price fields depend on the item's behaviour: start clean.
      unitPrice: '',
      cost: '',
      feePct: '',
      billingAmount: '',
      billDifferent: false,
    }))
  }

  const workBody = (): Record<string, unknown> => {
    if (adding) {
      return {
        ...(form.serviceItemId ? { serviceItemId: form.serviceItemId } : {}),
        description: form.description,
        categoryId: form.categoryId || null,
        source: form.source,
        serviceDate: form.serviceDate,
        qty: form.qty,
      }
    }
    const body: Record<string, unknown> = {}
    if (form.description !== initial.description) body.description = form.description
    if (form.categoryId !== initial.categoryId) body.categoryId = form.categoryId
    if (form.source !== initial.source) body.source = form.source
    if (form.serviceDate !== initial.serviceDate) body.serviceDate = form.serviceDate
    if (form.qty !== initial.qty) body.qty = form.qty
    return body
  }

  // The price fields sit behind "Advanced" while adding: a value typed there and then hidden again is never sent.
  const showPrice = canPrice && (!adding || advanced)
  const price = showPrice ? priceKeys(type, form, initial) : {}
  const changes: Record<string, unknown> = { ...(showWork ? workBody() : {}), ...price }
  // The reason belongs to a price change: asked for by the API once, and only while a price is part of this save.
  const needsReason = reasonPrompt !== null && Object.keys(price).length > 0

  // [Tahap 3] Kirim perubahan item ke server dan tangkap error validasi / alasan override
  const save = useMutation({
    mutationFn: () => {
      // The reason travels only once the API has asked for it, and only with a price change (it belongs to the price group).
      const body = {
        ...changes,
        ...(needsReason && reason.trim() ? { priceOverrideReason: reason.trim() } : {}),
      }
      return adding
        ? api.post(`/job-orders/${jobOrder.id}/items`, body)
        : api.put(`/job-order-items/${item.id}`, body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      onSaved()
    },
    onError: (e) => {
      const errors = getFieldErrors(e)
      setFieldErrors(errors)
      if (errors.priceOverrideReason) setReasonPrompt(errors.priceOverrideReason)
      // Being asked for a reason is a step of the form, not a failure: no toast for it alone.
      if (!(errors.priceOverrideReason && Object.keys(errors).length === 1)) {
        toast.error(getErrorMessage(e, t('common.error')))
      }
    },
  })

  const invalidWork =
    showWork &&
    (!form.serviceDate ||
      !form.qty.trim() ||
      (adding
        ? !form.serviceItemId && (!form.description.trim() || !form.categoryId)
        : !form.description.trim() || !form.categoryId))
  const canSave =
    !invalidWork &&
    Object.keys(changes).length > 0 &&
    !(needsReason && !reason.trim()) &&
    !save.isPending

  const submit = () => {
    setFieldErrors({})
    save.mutate()
  }

  const costHidden = !adding && !canSeeCost

  // --- C. Blok Field Harga & Kotak Alasan ---
  const priceFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <p className="text-xs text-muted-foreground sm:col-span-2">
        {t('jobSheet.form.pricesIn', { currency: jobOrder.currency })} ·{' '}
        {t(`jobSheet.form.hint.${type}`)}
      </p>

      {type !== 'cost_plus_percent' && (
        <div className="grid gap-2">
          <Label htmlFor="js-unit-price">{t('jobSheet.form.unitPrice')}</Label>
          <Input
            id="js-unit-price"
            type="number"
            min={0}
            max={MAX_AMOUNT}
            step="0.01"
            inputMode="decimal"
            aria-invalid={!!fieldErrors.unitPrice}
            value={form.unitPrice}
            onChange={(e) => set('unitPrice', e.target.value)}
          />
          {adding && type === 'fixed_unit' && (
            <p className="text-xs text-muted-foreground">
              {t('jobSheet.form.unitPriceHint')}
            </p>
          )}
          <FieldError message={fieldErrors.unitPrice} />
        </div>
      )}

      {type === 'cost_plus_percent' && (
        <div className="grid gap-2">
          <Label htmlFor="js-fee-pct">{t('jobSheet.form.feePct')}</Label>
          <Input
            id="js-fee-pct"
            type="number"
            min={0}
            max={999.99}
            step="0.01"
            inputMode="decimal"
            required={!adding && canSeeCost}
            aria-invalid={!!fieldErrors.feePct}
            value={form.feePct}
            onChange={(e) => set('feePct', e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {adding
              ? t('jobSheet.form.feeHintAdd')
              : costHidden
                ? t('jobSheet.form.feeKeep')
                : ''}
          </p>
          <FieldError message={fieldErrors.feePct} />
        </div>
      )}

      <div className="grid gap-2">
        <Label htmlFor="js-cost">{t('jobSheet.form.cost')}</Label>
        <Input
          id="js-cost"
          type="number"
          min={0}
          max={MAX_AMOUNT}
          step="0.01"
          inputMode="decimal"
          aria-invalid={!!fieldErrors.cost}
          value={form.cost}
          onChange={(e) => set('cost', e.target.value)}
        />
        {type === 'ad_hoc' && (
          <p className="text-xs text-muted-foreground">{t('jobSheet.form.costAdHocHint')}</p>
        )}
        {costHidden && (
          <p className="text-xs text-muted-foreground">{t('jobSheet.form.costKeep')}</p>
        )}
        <FieldError message={fieldErrors.cost} />
      </div>

      {computable ? (
        <div className="grid gap-2 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={form.billDifferent}
              onCheckedChange={(v) => set('billDifferent', v === true)}
            />
            {t('jobSheet.form.billDifferent')}
          </label>
          {form.billDifferent && (
            <>
              <Label htmlFor="js-billing">{t('jobSheet.form.billingAmount')}</Label>
              <Input
                id="js-billing"
                type="number"
                min={0}
                max={MAX_AMOUNT}
                step="0.01"
                inputMode="decimal"
                aria-invalid={!!fieldErrors.billingAmount}
                value={form.billingAmount}
                onChange={(e) => set('billingAmount', e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t('jobSheet.form.billDifferentHint')}
              </p>
            </>
          )}
          <FieldError message={fieldErrors.billingAmount} />
        </div>
      ) : (
        <div className="grid gap-2">
          <Label htmlFor="js-billing">{t('jobSheet.form.billingAmount')}</Label>
          <Input
            id="js-billing"
            type="number"
            min={0}
            max={MAX_AMOUNT}
            step="0.01"
            inputMode="decimal"
            aria-invalid={!!fieldErrors.billingAmount}
            value={form.billingAmount}
            onChange={(e) => set('billingAmount', e.target.value)}
          />
          <FieldError message={fieldErrors.billingAmount} />
        </div>
      )}
    </div>
  )

  // Outside the price fields: whatever the "Advanced" toggle does, a reason the API asked for is on screen.
  const reasonBox = needsReason && (
    <div
      className="grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 sm:col-span-2 dark:border-amber-700 dark:bg-amber-950/30"
      data-testid="reason-box"
    >
      <Label htmlFor="js-reason">{t('jobSheet.form.reason')} *</Label>
      <FieldError message={reasonPrompt ?? undefined} />
      <Textarea
        id="js-reason"
        rows={2}
        maxLength={500}
        required
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </div>
  )

  // --- D. Render Dialog ---
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} dirty={dirty}>
      <DialogContent className="max-h-[92svh] overflow-y-auto rounded-2xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {adding ? t('jobSheet.addItem') : t('jobSheet.editItem')}
          </DialogTitle>
          <DialogDescription>
            {adding
              ? t('jobSheet.form.addHint')
              : catalogItem
                ? `${catalogItem.code} · ${catalogItem.name}`
                : t('jobSheet.noCatalogItem')}
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          {adding && (
            <div className="grid gap-2 sm:col-span-2">
              <Label>{t('jobSheet.form.catalogItem')}</Label>
              <SearchableSelect
                {...catalogLookup}
                aria-label={t('jobSheet.form.catalogItem')}
                aria-invalid={!!fieldErrors.serviceItemId}
                placeholder={t('jobSheet.noCatalogItem')}
                clearable
                value={form.serviceItemId}
                onChange={(v) => pickItem(v)}
              />
              <FieldError message={fieldErrors.serviceItemId} />
              {quoteReady && (
                <p className="text-sm text-muted-foreground" data-testid="price-quote">
                  {quote.isPending
                    ? t('jobSheet.quote.loading')
                    : quote.isError
                      ? t('jobSheet.quote.failed')
                      : quoteText(t, quote.data, jobOrder.currency)}
                </p>
              )}
            </div>
          )}

          {showWork && (
            <>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="js-description">
                  {t('jobSheet.form.description')}
                  {form.serviceItemId && adding ? '' : ' *'}
                </Label>
                <Textarea
                  id="js-description"
                  rows={2}
                  maxLength={1000}
                  aria-invalid={!!fieldErrors.description}
                  value={form.description}
                  onChange={(e) => set('description', e.target.value)}
                />
                <FieldError message={fieldErrors.description} />
              </div>

              <div className="grid gap-2">
                <Label>
                  {t('jobSheet.form.category')}
                  {form.serviceItemId && adding ? '' : ' *'}
                </Label>
                <SearchableSelect
                  aria-label={t('jobSheet.form.category')}
                  aria-invalid={!!fieldErrors.categoryId}
                  placeholder={t('select.placeholder')}
                  options={categoryOptions}
                  isLoading={categoriesLoading}
                  isError={categoriesError}
                  onRetry={() => void refetchCategories()}
                  value={form.categoryId || null}
                  onChange={(v) => set('categoryId', v ?? '')}
                />
                <FieldError message={fieldErrors.categoryId} />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="js-source">{t('jobSheet.form.source')}</Label>
                <Select
                  value={form.source}
                  onValueChange={(v) => set('source', v as JobOrderItemSource)}
                >
                  <SelectTrigger id="js-source" aria-invalid={!!fieldErrors.source}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SOURCES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {t(`jobSheet.source.${s}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError message={fieldErrors.source} />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="js-service-date">
                  {t('jobSheet.form.serviceDate')} *
                </Label>
                <Input
                  id="js-service-date"
                  type="date"
                  required
                  min={DATE_MIN}
                  max={DATE_MAX}
                  aria-invalid={!!fieldErrors.serviceDate}
                  value={form.serviceDate}
                  onChange={(e) => set('serviceDate', e.target.value)}
                />
                <FieldError message={fieldErrors.serviceDate} />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="js-qty">
                  {t('jobSheet.form.qty')} *{catalogItem?.unit ? ` (${catalogItem.unit})` : ''}
                </Label>
                <Input
                  id="js-qty"
                  type="number"
                  required
                  min={0.001}
                  max={999999999.999}
                  step="0.001"
                  inputMode="decimal"
                  aria-invalid={!!fieldErrors.qty}
                  value={form.qty}
                  onChange={(e) => set('qty', e.target.value)}
                />
                <FieldError message={fieldErrors.qty} />
              </div>
            </>
          )}

          {canPrice && adding && (
            <div className="grid gap-3 sm:col-span-2">
              <button
                type="button"
                className="flex items-center gap-1 self-start text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                aria-expanded={advanced}
                onClick={() => setAdvanced((v) => !v)}
              >
                {advanced ? (
                  <ChevronDown className="size-4" />
                ) : (
                  <ChevronRight className="size-4" />
                )}
                {t('jobSheet.form.advanced')}
              </button>
              {showPrice && priceFields}
            </div>
          )}

          {canPrice && !adding && (
            <div className="grid gap-3 border-t border-border pt-4 sm:col-span-2">
              <h3 className="text-sm font-semibold">{t('jobSheet.form.pricing')}</h3>
              {priceFields}
            </div>
          )}

          {reasonBox}

          <DialogFooter className="pt-2 sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={onClose}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
              disabled={!canSave}
            >
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
