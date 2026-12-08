/**
 * ============================================================================
 * @file JobSheetItemDialog.tsx
 * @description Modal formulir Tambah dan Ubah Item Job Sheet dengan pemisahan
 *              hak akses field pekerjaan (`canAdd`) vs field harga (`canPrice`),
 *              lookup harga katalog otomatis (`price-quote`), 4 rumus tarif maritim
 *              (`gt_block_rate`, `fixed_plus_gt_min`, `tiered_gt_flat`,
 *              `tiered_gt_hourly`) beserta pratinjau `formula_text`, biaya valuta
 *              asing + kurs FX, diskon per item, mode handling fee (`inline` vs
 *              `separate_line`), nama kru, dan hari dock yang dikecualikan.
 *
 * ALUR KERJA (JOB SHEET ITEM FORM FLOW):
 * 1. Menginisialisasi state form dari `item` (null untuk mode Tambah, objek untuk Edit).
 * 2. Jika item katalog dipilih saat menambah, mengambil kutipan harga & pratinjau
 *    rumus maritim secara reaktif via `GET /service-items/{id}/price-quote`.
 * 3. Menghitung diff field pekerjaan (`workBody`), parameter rumus (`formulaParams`),
 *    dan harga (`priceKeys`) agar hanya grup field yang diizinkan dan berubah yang dikirim.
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
import { CURRENCIES } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatAmount } from '@/lib/format'
import { categoryToOption, seenServiceItem, serviceItemLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import type {
  HandlingFeeMode,
  InvoiceLineCategory,
  JobOrderItem,
  JobOrderItemSource,
  PriceQuote,
  ServicePricingType,
  VesselTradeType,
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

const isFormulaType = (type: ServicePricingType): boolean =>
  type === 'gt_block_rate' ||
  type === 'fixed_plus_gt_min' ||
  type === 'tiered_gt_flat' ||
  type === 'tiered_gt_hourly'

type Form = {
  serviceItemId: string | null
  description: string
  categoryId: string
  source: JobOrderItemSource
  serviceDate: string
  qty: string
  crewName: string
  dockDaysExcluded: string
  unitPrice: string
  cost: string
  costCurrency: string
  costOriginal: string
  exchangeRate: string
  feePct: string
  discountPct: string
  handlingFeeMode: HandlingFeeMode
  billingAmount: string
  /** Fixed-unit, cost-plus, and formula items: the amount to bill is typed by hand instead of calculated. */
  billDifferent: boolean
  // Maritime formula parameters (`formulaParams`)
  fpDays: string
  fpPeriods: string
  fpTrips: string
  fpHours: string
  fpWays: string
  fpTugCount: string
  fpGt: string
  fpTradeType: '' | VesselTradeType
  fpExchangeRate: string
}

/** "2.500" -> "2.5", "1.000" -> "1": what a person would type, so an untouched quantity does not count as a change. */
const trimZeros = (value: string) =>
  value.includes('.') ? value.replace(/\.?0+$/, '') : value

/** An input value as the API wants it: empty means null, anything else is sent as typed. */
const val = (value: string): string | null => (value.trim() === '' ? null : value.trim())

const paramStr = (
  params: Record<string, unknown> | null | undefined,
  key: string,
): string => {
  const raw = params?.[key]
  return raw === undefined || raw === null ? '' : String(raw)
}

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
      crewName: '',
      dockDaysExcluded: '',
      unitPrice: '',
      cost: '',
      costCurrency: '',
      costOriginal: '',
      exchangeRate: '',
      feePct: '',
      discountPct: '',
      handlingFeeMode: 'inline',
      billingAmount: '',
      billDifferent: false,
      fpDays: '',
      fpPeriods: '',
      fpTrips: '',
      fpHours: '',
      fpWays: '',
      fpTugCount: '',
      fpGt: '',
      fpTradeType: '',
      fpExchangeRate: '',
    }
  }
  const computable = (item.service_item?.pricing_type ?? 'ad_hoc') !== 'ad_hoc'
  const fp = item.formula_params
  const tradeRaw = paramStr(fp, 'trade_type')
  const fpTradeType: '' | VesselTradeType =
    tradeRaw === 'foreign' || tradeRaw === 'domestic' ? tradeRaw : ''

  return {
    serviceItemId: item.service_item_id,
    description: item.description,
    categoryId: item.category_id,
    source: item.source,
    serviceDate: item.service_date,
    qty: trimZeros(item.qty),
    crewName: item.crew_name ?? '',
    dockDaysExcluded:
      item.dock_days_excluded != null && item.dock_days_excluded > 0
        ? String(item.dock_days_excluded)
        : '',
    unitPrice: item.unit_price ?? '',
    // Absent without costs.view: an untouched empty field then means "keep", never "clear".
    cost: item.cost ?? '',
    costCurrency: item.cost_currency ?? '',
    costOriginal: item.cost_original ?? '',
    exchangeRate: item.exchange_rate ?? '',
    feePct: item.fee_pct ?? '',
    discountPct: item.discount_pct ?? '',
    handlingFeeMode: item.handling_fee_mode ?? 'inline',
    // A calculated amount is not shown in the field: only a typed one is.
    billingAmount:
      computable && !item.billing_overridden ? '' : (item.billing_amount ?? ''),
    billDifferent: computable && item.billing_overridden,
    fpDays: paramStr(fp, 'days'),
    fpPeriods: paramStr(fp, 'periods'),
    fpTrips: paramStr(fp, 'trips'),
    fpHours: paramStr(fp, 'hours'),
    fpWays: paramStr(fp, 'ways'),
    fpTugCount: paramStr(fp, 'tug_count'),
    fpGt: paramStr(fp, 'gt'),
    fpTradeType,
    fpExchangeRate: paramStr(fp, 'exchange_rate'),
  }
}

/**
 * Menyusun objek `formulaParams` dari input formulir maritim yang terisi.
 */
function buildFormulaParams(
  type: ServicePricingType,
  f: Form,
): Record<string, unknown> | null {
  if (!isFormulaType(type)) return null

  const out: Record<string, unknown> = {}
  const putNum = (key: string, raw: string) => {
    const trimmed = raw.trim()
    if (trimmed !== '') out[key] = Number(trimmed)
  }

  if (type === 'gt_block_rate') {
    putNum('days', f.fpDays)
    putNum('periods', f.fpPeriods)
    putNum('gt', f.fpGt)
  } else if (type === 'fixed_plus_gt_min') {
    putNum('trips', f.fpTrips)
    putNum('gt', f.fpGt)
  } else if (type === 'tiered_gt_flat') {
    if (f.fpTradeType) out.trade_type = f.fpTradeType
    putNum('gt', f.fpGt)
    putNum('exchange_rate', f.fpExchangeRate)
  } else if (type === 'tiered_gt_hourly') {
    putNum('hours', f.fpHours)
    putNum('ways', f.fpWays)
    putNum('tug_count', f.fpTugCount)
    if (f.fpTradeType) out.trade_type = f.fpTradeType
    putNum('gt', f.fpGt)
    putNum('exchange_rate', f.fpExchangeRate)
  }

  return Object.keys(out).length > 0 ? out : null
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
  if (differs(form.costCurrency, initial.costCurrency)) {
    body.costCurrency = val(form.costCurrency)
  }
  if (differs(form.costOriginal, initial.costOriginal)) {
    body.costOriginal = val(form.costOriginal)
  }
  if (differs(form.exchangeRate, initial.exchangeRate)) {
    body.exchangeRate = val(form.exchangeRate)
  }
  // A cost-plus item always has a fee: clearing it is not a change the API accepts, so an empty field is "no change".
  if (
    type === 'cost_plus_percent' &&
    val(form.feePct) !== null &&
    differs(form.feePct, initial.feePct)
  ) {
    body.feePct = val(form.feePct)
  }
  if (differs(form.discountPct, initial.discountPct)) {
    body.discountPct = val(form.discountPct)
  }
  if (form.handlingFeeMode !== initial.handlingFeeMode) {
    body.handlingFeeMode = form.handlingFeeMode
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
 * Menyusun ringkasan kutipan harga katalog sesuai tipe harga layanan (termasuk 4 rumus maritim).
 */
function quoteText(
  t: ReturnType<typeof useTranslation>['t'],
  quote: PriceQuote,
  currency: string,
  isId: boolean,
): string {
  const source = t(`jobSheet.priceSource.${quote.source}`)
  if (quote.pricing_type === 'ad_hoc') return t('jobSheet.quote.adHoc')
  if (quote.pricing_type === 'cost_plus_percent') {
    return quote.fee_pct != null
      ? t('jobSheet.quote.costPlusFee', { fee: formatAmount(quote.fee_pct), source })
      : t('jobSheet.quote.costPlus')
  }
  if (isFormulaType(quote.pricing_type)) {
    if (quote.formula_text && quote.billing_amount != null) {
      return `${quote.formula_text} = ${currency} ${formatAmount(quote.billing_amount)}`
    }
    if (quote.resolved_gt) {
      return isId
        ? `Tarif maritim (GRT ${quote.resolved_gt}): lengkapi parameter rumus/kurs untuk pratinjau.`
        : `Maritime formula (GT ${quote.resolved_gt}): enter formula/FX params to preview.`
    }
    return isId
      ? 'Tarif rumus maritim: isi parameter atau GRT untuk menghitung otomatis.'
      : 'Maritime formula: fill parameters or GT to compute automatically.'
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
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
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
  const formulaBased = isFormulaType(type)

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

  // [Tahap 2] Ambil kutipan harga & pratinjau rumus maritim secara reaktif saat item katalog dipilih
  const quoteReady =
    adding &&
    !!form.serviceItemId &&
    /^\d{4}-\d{2}-\d{2}$/.test(form.serviceDate) &&
    form.serviceDate >= DATE_MIN &&
    form.serviceDate <= DATE_MAX

  const quoteParams = useMemo(() => {
    const base: Record<string, string> = {
      job_order_id: jobOrder.id,
      service_date: form.serviceDate,
    }
    if (!formulaBased) return base

    if (form.qty.trim()) base.qty = form.qty.trim()
    if (form.fpDays.trim()) base.days = form.fpDays.trim()
    if (form.fpPeriods.trim()) base.periods = form.fpPeriods.trim()
    if (form.fpTrips.trim()) base.trips = form.fpTrips.trim()
    if (form.fpHours.trim()) base.hours = form.fpHours.trim()
    if (form.fpWays.trim()) base.ways = form.fpWays.trim()
    if (form.fpTugCount.trim()) base.tugCount = form.fpTugCount.trim()
    if (form.dockDaysExcluded.trim()) base.dockDaysExcluded = form.dockDaysExcluded.trim()
    if (form.fpExchangeRate.trim()) base.exchangeRate = form.fpExchangeRate.trim()
    if (form.discountPct.trim()) base.discountPct = form.discountPct.trim()
    if (form.fpTradeType) base.tradeType = form.fpTradeType
    if (form.fpGt.trim()) base.gt = form.fpGt.trim()
    return base
  }, [
    formulaBased,
    form.discountPct,
    form.dockDaysExcluded,
    form.fpDays,
    form.fpExchangeRate,
    form.fpGt,
    form.fpHours,
    form.fpPeriods,
    form.fpTradeType,
    form.fpTrips,
    form.fpTugCount,
    form.fpWays,
    form.qty,
    form.serviceDate,
    jobOrder.id,
  ])

  const quote = useQuery({
    queryKey: ['service-items', 'quote', form.serviceItemId, quoteParams],
    enabled: quoteReady,
    queryFn: async () =>
      (
        await api.get<{ data: PriceQuote }>(
          `/service-items/${form.serviceItemId}/price-quote`,
          { params: quoteParams },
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
      // The price & formula fields depend on the item's behaviour: start clean.
      unitPrice: '',
      cost: '',
      costCurrency: '',
      costOriginal: '',
      exchangeRate: '',
      feePct: '',
      discountPct: '',
      handlingFeeMode: 'inline',
      billingAmount: '',
      billDifferent: false,
      dockDaysExcluded: '',
      fpDays: '',
      fpPeriods: '',
      fpTrips: '',
      fpHours: '',
      fpWays: '',
      fpTugCount: '',
      fpGt: '',
      fpTradeType: '',
      fpExchangeRate: '',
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
        ...(val(form.crewName) ? { crewName: val(form.crewName) } : {}),
        ...(val(form.dockDaysExcluded)
          ? { dockDaysExcluded: Number(form.dockDaysExcluded) }
          : {}),
      }
    }
    const body: Record<string, unknown> = {}
    if (form.description !== initial.description) body.description = form.description
    if (form.categoryId !== initial.categoryId) body.categoryId = form.categoryId
    if (form.source !== initial.source) body.source = form.source
    if (form.serviceDate !== initial.serviceDate) body.serviceDate = form.serviceDate
    if (form.qty !== initial.qty) body.qty = form.qty
    if (val(form.crewName) !== val(initial.crewName)) body.crewName = val(form.crewName)
    if (val(form.dockDaysExcluded) !== val(initial.dockDaysExcluded)) {
      body.dockDaysExcluded =
        form.dockDaysExcluded.trim() === '' ? 0 : Number(form.dockDaysExcluded)
    }
    return body
  }

  const nextFormulaParams = buildFormulaParams(type, form)
  const initialFormulaParams = buildFormulaParams(type, initial)
  const formulaParamsChanged =
    formulaBased &&
    JSON.stringify(nextFormulaParams) !== JSON.stringify(initialFormulaParams)

  // The price fields sit behind "Advanced" while adding: a value typed there and then hidden again is never sent.
  const showPrice = canPrice && (!adding || advanced)
  const price = showPrice ? priceKeys(type, form, initial) : {}
  const changes: Record<string, unknown> = {
    ...(showWork ? workBody() : {}),
    ...(adding && nextFormulaParams ? { formulaParams: nextFormulaParams } : {}),
    ...(!adding && formulaParamsChanged ? { formulaParams: nextFormulaParams } : {}),
    ...price,
  }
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
  const convertedPreview =
    form.costOriginal.trim() !== '' &&
    form.costCurrency &&
    form.costCurrency !== jobOrder.currency &&
    Number(form.exchangeRate) > 0
      ? (Number(form.costOriginal) / Number(form.exchangeRate)).toFixed(2)
      : null

  // --- C. Blok Parameter Rumus Maritim ---
  const formulaFields = formulaBased && (
    <div className="grid gap-3 rounded-xl border border-gold-300/60 bg-gold-100/40 p-3.5 sm:col-span-2 sm:grid-cols-2 dark:border-gold-700/40 dark:bg-gold-900/15">
      <div className="sm:col-span-2">
        <p className="text-xs font-semibold text-foreground">
          {t(`reference.catalog.pricingType.${type}`)}
        </p>
        {quote.data?.resolved_gt && (
          <p className="text-[11px] text-muted-foreground">
            {isId ? 'GT terdeteksi dari kapal:' : 'Resolved vessel GT:'}{' '}
            <span className="font-mono font-semibold text-foreground">
              {quote.data.resolved_gt}
            </span>
          </p>
        )}
      </div>

      {type === 'gt_block_rate' && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-days">{isId ? 'Jumlah Hari Labuh' : 'Anchorage Days'}</Label>
            <Input
              id="fp-days"
              type="number"
              min={1}
              step="1"
              inputMode="numeric"
              placeholder="e.g. 14"
              value={form.fpDays}
              onChange={(e) => set('fpDays', e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-periods">{isId ? 'Blok Periode (Opsional)' : 'Periods Override'}</Label>
            <Input
              id="fp-periods"
              type="number"
              min={1}
              step="1"
              inputMode="numeric"
              placeholder="auto from days"
              value={form.fpPeriods}
              onChange={(e) => set('fpPeriods', e.target.value)}
            />
          </div>
          {showWork && (
            <div className="grid gap-1.5">
              <Label htmlFor="js-dock-days">
                {isId ? 'Hari Dock Dikecualikan' : 'Dock Days Excluded'}
              </Label>
              <Input
                id="js-dock-days"
                type="number"
                min={0}
                max={3650}
                step="1"
                inputMode="numeric"
                placeholder="0"
                value={form.dockDaysExcluded}
                onChange={(e) => set('dockDaysExcluded', e.target.value)}
              />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="fp-gt">{isId ? 'Override GT' : 'GT Override'}</Label>
            <Input
              id="fp-gt"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              placeholder={quote.data?.resolved_gt ?? 'auto'}
              value={form.fpGt}
              onChange={(e) => set('fpGt', e.target.value)}
            />
          </div>
        </>
      )}

      {type === 'fixed_plus_gt_min' && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-trips">{isId ? 'Jumlah Trip Pandu' : 'Pilotage Trips'}</Label>
            <Input
              id="fp-trips"
              type="number"
              min={1}
              step="1"
              inputMode="numeric"
              placeholder="1 or 2"
              value={form.fpTrips}
              onChange={(e) => set('fpTrips', e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-gt">{isId ? 'Override GT' : 'GT Override'}</Label>
            <Input
              id="fp-gt"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              placeholder={quote.data?.resolved_gt ?? 'auto (tug + barge)'}
              value={form.fpGt}
              onChange={(e) => set('fpGt', e.target.value)}
            />
          </div>
        </>
      )}

      {type === 'tiered_gt_flat' && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-trade-flat">{t('reference.tradeType')}</Label>
            <Select
              value={form.fpTradeType || '__auto__'}
              onValueChange={(v) =>
                set('fpTradeType', v === '__auto__' ? '' : (v as VesselTradeType))
              }
            >
              <SelectTrigger id="fp-trade-flat">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__auto__">
                  {isId ? 'Ikuti kapal' : 'Vessel default'}
                </SelectItem>
                <SelectItem value="foreign">{t('reference.tradeTypes.foreign')}</SelectItem>
                <SelectItem value="domestic">{t('reference.tradeTypes.domestic')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-gt">{isId ? 'Override GT' : 'GT Override'}</Label>
            <Input
              id="fp-gt"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              placeholder={quote.data?.resolved_gt ?? 'auto'}
              value={form.fpGt}
              onChange={(e) => set('fpGt', e.target.value)}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="fp-fx-flat">
              {isId ? 'Kurs FX (jika tarif IDR ke USD)' : 'FX Rate (if tariff IDR to USD)'}
            </Label>
            <Input
              id="fp-fx-flat"
              type="number"
              min={0}
              step="0.000001"
              inputMode="decimal"
              placeholder="e.g. 14000"
              value={form.fpExchangeRate}
              onChange={(e) => set('fpExchangeRate', e.target.value)}
            />
          </div>
        </>
      )}

      {type === 'tiered_gt_hourly' && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-hours">{isId ? 'Jam Tunda (Hours)' : 'Tug Hours'}</Label>
            <Input
              id="fp-hours"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              placeholder="min 2.17 / way"
              value={form.fpHours}
              onChange={(e) => set('fpHours', e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-ways">{isId ? 'Jumlah Way' : 'Ways'}</Label>
            <Input
              id="fp-ways"
              type="number"
              min={1}
              step="1"
              inputMode="numeric"
              placeholder="1 or 2"
              value={form.fpWays}
              onChange={(e) => set('fpWays', e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-tugs">{isId ? 'Jumlah Kapal Tunda' : 'Tug Count'}</Label>
            <Input
              id="fp-tugs"
              type="number"
              min={1}
              step="1"
              inputMode="numeric"
              placeholder="1"
              value={form.fpTugCount}
              onChange={(e) => set('fpTugCount', e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-trade-hourly">{t('reference.tradeType')}</Label>
            <Select
              value={form.fpTradeType || '__auto__'}
              onValueChange={(v) =>
                set('fpTradeType', v === '__auto__' ? '' : (v as VesselTradeType))
              }
            >
              <SelectTrigger id="fp-trade-hourly">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__auto__">
                  {isId ? 'Ikuti kapal' : 'Vessel default'}
                </SelectItem>
                <SelectItem value="foreign">{t('reference.tradeTypes.foreign')}</SelectItem>
                <SelectItem value="domestic">{t('reference.tradeTypes.domestic')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-gt">{isId ? 'Override GT' : 'GT Override'}</Label>
            <Input
              id="fp-gt"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              placeholder={quote.data?.resolved_gt ?? 'auto'}
              value={form.fpGt}
              onChange={(e) => set('fpGt', e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fp-fx-hourly">
              {isId ? 'Kurs FX (IDR → CCY)' : 'FX Rate (IDR → CCY)'}
            </Label>
            <Input
              id="fp-fx-hourly"
              type="number"
              min={0}
              step="0.000001"
              inputMode="decimal"
              placeholder="e.g. 14000"
              value={form.fpExchangeRate}
              onChange={(e) => set('fpExchangeRate', e.target.value)}
            />
          </div>
        </>
      )}

      {!adding && item.formula_text && (
        <div className="rounded-lg border border-border bg-card px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground sm:col-span-2">
          {item.formula_text}
        </div>
      )}
    </div>
  )

  // --- D. Blok Field Harga, FX Biaya & Diskon ---
  const priceFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <p className="text-xs text-muted-foreground sm:col-span-2">
        {t('jobSheet.form.pricesIn', { currency: jobOrder.currency })} ·{' '}
        {formulaBased
          ? isId
            ? 'Nominal dihitung otomatis dari rumus maritim di atas.'
            : 'Amount is calculated from the maritime formula above.'
          : t(`jobSheet.form.hint.${type}`)}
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

      {/* Diskon Persentase per Item & Mode Handling Fee */}
      <div className="grid gap-2">
        <Label htmlFor="js-discount-pct">{t('reference.catalog.discountPct')}</Label>
        <Input
          id="js-discount-pct"
          type="number"
          min={0}
          max={100}
          step="0.01"
          inputMode="decimal"
          placeholder="0.00"
          aria-invalid={!!fieldErrors.discountPct}
          value={form.discountPct}
          onChange={(e) => set('discountPct', e.target.value)}
        />
        <FieldError message={fieldErrors.discountPct} />
      </div>

      {type === 'cost_plus_percent' && (
        <div className="grid gap-2">
          <Label htmlFor="js-handling-mode">
            {isId ? 'Mode Handling Fee' : 'Handling Fee Mode'}
          </Label>
          <Select
            value={form.handlingFeeMode}
            onValueChange={(v) => set('handlingFeeMode', v as HandlingFeeMode)}
          >
            <SelectTrigger id="js-handling-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="inline">
                {isId ? 'Gabung di item (Inline)' : 'Inline (rolled into item)'}
              </SelectItem>
              <SelectItem value="separate_line">
                {isId
                  ? 'Baris terpisah di invoice (Separate line)'
                  : 'Separate line on invoice'}
              </SelectItem>
            </SelectContent>
          </Select>
          <FieldError message={fieldErrors.handlingFeeMode} />
        </div>
      )}

      {/* Konversi Biaya Valuta Asing (FX Cost -> Job Order Currency) */}
      {(type === 'cost_plus_percent' || type === 'ad_hoc' || form.costOriginal !== '') && (
        <div className="grid gap-3 rounded-xl border border-border/80 bg-muted/30 p-3 sm:col-span-2 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="js-cost-currency">
              {isId ? 'Mata Uang Biaya Asal' : 'Original Cost Currency'}
            </Label>
            <Select
              value={form.costCurrency || '__same__'}
              onValueChange={(v) => set('costCurrency', v === '__same__' ? '' : v)}
            >
              <SelectTrigger id="js-cost-currency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__same__">
                  {jobOrder.currency} ({isId ? 'Sama' : 'Same'})
                </SelectItem>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={fieldErrors.costCurrency} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="js-cost-original">
              {isId ? 'Nominal Biaya Asal' : 'Original Cost Amount'}
            </Label>
            <Input
              id="js-cost-original"
              type="number"
              min={0}
              max={MAX_AMOUNT}
              step="0.01"
              inputMode="decimal"
              aria-invalid={!!fieldErrors.costOriginal}
              value={form.costOriginal}
              onChange={(e) => set('costOriginal', e.target.value)}
            />
            <FieldError message={fieldErrors.costOriginal} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="js-exchange-rate">
              {isId ? 'Kurs Konversi' : 'Exchange Rate'}
            </Label>
            <Input
              id="js-exchange-rate"
              type="number"
              min={0}
              step="0.000001"
              inputMode="decimal"
              placeholder="e.g. 14000"
              aria-invalid={!!fieldErrors.exchangeRate}
              value={form.exchangeRate}
              onChange={(e) => set('exchangeRate', e.target.value)}
            />
            <FieldError message={fieldErrors.exchangeRate} />
          </div>
          {convertedPreview !== null && (
            <p className="font-mono text-xs text-muted-foreground sm:col-span-3">
              {form.costCurrency} {formatAmount(form.costOriginal)} / {form.exchangeRate} ={' '}
              <strong className="text-foreground">
                {jobOrder.currency} {formatAmount(convertedPreview)}
              </strong>
            </p>
          )}
        </div>
      )}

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

  // --- E. Render Dialog ---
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
                      : quoteText(t, quote.data, jobOrder.currency, isId)}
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

              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="js-crew-name">
                  {isId ? 'Nama Kru (Opsional — untuk item per kru)' : 'Crew Name (Optional — for per-crew items)'}
                </Label>
                <Input
                  id="js-crew-name"
                  maxLength={120}
                  placeholder={isId ? 'Mis. Capt. Ahmad' : 'e.g. Capt. Ahmad'}
                  aria-invalid={!!fieldErrors.crewName}
                  value={form.crewName}
                  onChange={(e) => set('crewName', e.target.value)}
                />
                <FieldError message={fieldErrors.crewName} />
              </div>
            </>
          )}

          {formulaFields}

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
