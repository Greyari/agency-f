/**
 * ============================================================================
 * @file RowInspectorDrawer.tsx
 * @description Panel samping kanan (Right-Side Contextual Inspector Drawer) pada
 *              Billing Canvas untuk menyunting parameter formula maritim secara
 *              mendalam (`multiplier_pct` 100%/50%/80%, `deduction_amount`,
 *              `deduction_note`, `dock_days_excluded`, `discount_pct`,
 *              `handling_fee_mode`, kurs FX), memilih preset Tariff Menu &
 *              kru dari Call Crew Roster, serta pratinjau/unggah lampiran.
 *
 * ALUR KERJA (ROW INSPECTOR DRAWER FLOW):
 * 1. Menginisialisasi state inspektor dari `item` yang diklik pada node kanvas.
 * 2. Jika item berasal dari katalog layanan, memanggil `GET /service-items/{id}/price-quote`
 *    secara reaktif (termasuk `multiplierPct`, `deductionAmount`, `deductionNote`)
 *    untuk pratinjau hasil & teks rumus sebelum disimpan.
 * 3. Mengirim pembaruan ke `PUT /job-order-items/{id}` lalu menyegarkan kanvas.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Eye, Paperclip, Save, Sparkles, Users } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatAmount } from '@/lib/format'
import { seenServiceItem, serviceItemLookup } from '@/lib/lookups'
import type {
  HandlingFeeMode,
  JobOrder,
  JobOrderCrew,
  JobOrderItem,
  JobOrderItemAttachment,
  PriceQuote,
  ServicePricingType,
  VesselTradeType,
} from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { paramText } from './canvasHelpers'

// ============================================================================
// 1. DEFINISI STATE & HELPER FORMULA (INSPECTOR TYPES)
// ============================================================================

type InspectorState = {
  serviceItemId: string | null
  description: string
  serviceDate: string
  qty: string
  crewName: string
  unitPrice: string
  cost: string
  costOriginal: string
  costCurrency: string
  exchangeRate: string
  feePct: string
  discountPct: string
  handlingFeeMode: HandlingFeeMode
  dockDaysExcluded: string
  multiplierPct: string
  deductionAmount: string
  deductionNote: string
  fpDays: string
  fpTrips: string
  fpHours: string
  fpWays: string
  fpTugCount: string
  fpGt: string
  fpTradeType: '' | VesselTradeType
  fpExchangeRate: string
  billingAmount: string
}

function buildInspectorState(item: JobOrderItem, globalFxRate: string): InspectorState {
  const fp = item.formula_params
  const tradeRaw = paramText(fp, 'trade_type')
  const fpTradeType: '' | VesselTradeType =
    tradeRaw === 'foreign' || tradeRaw === 'domestic' ? tradeRaw : ''

  return {
    serviceItemId: item.service_item_id,
    description: item.description,
    serviceDate: item.service_date,
    qty: String(Number(item.qty)),
    crewName: item.crew_name ?? '',
    unitPrice: item.unit_price ?? '',
    cost: item.cost ?? '',
    costOriginal: item.cost_original ?? '',
    costCurrency: item.cost_currency ?? '',
    exchangeRate: item.exchange_rate ?? '',
    feePct: item.fee_pct ?? '',
    discountPct: item.discount_pct ?? '',
    handlingFeeMode: item.handling_fee_mode ?? 'inline',
    dockDaysExcluded:
      item.dock_days_excluded != null && item.dock_days_excluded > 0
        ? String(item.dock_days_excluded)
        : '',
    multiplierPct: paramText(fp, 'multiplier_pct') || '100',
    deductionAmount: paramText(fp, 'deduction_amount'),
    deductionNote: paramText(fp, 'deduction_note'),
    fpDays: paramText(fp, 'days'),
    fpTrips: paramText(fp, 'trips'),
    fpHours: paramText(fp, 'hours'),
    fpWays: paramText(fp, 'ways'),
    fpTugCount: paramText(fp, 'tug_count'),
    fpGt: paramText(fp, 'gt'),
    fpTradeType,
    fpExchangeRate: paramText(fp, 'exchange_rate') || globalFxRate || '',
    billingAmount: item.billing_overridden ? (item.billing_amount ?? '') : '',
  }
}

// ============================================================================
// 2. KOMPONEN DRAWER UTAMA (ROW INSPECTOR DRAWER)
// ============================================================================

/**
 * Wrapper Sheet yang me-remount `InspectorBody` per `item.id` agar state selalu segar.
 */
export default function RowInspectorDrawer({
  item,
  jobOrder,
  crewRoster,
  globalFxRate,
  canAdd,
  canPrice,
  canSeeCost,
  onClose,
  onSaved,
  onOpenAttachments,
  onPreviewAttachment,
}: {
  item: JobOrderItem | null
  jobOrder: Pick<JobOrder, 'id' | 'currency'>
  crewRoster: JobOrderCrew[]
  globalFxRate: string
  canAdd: boolean
  canPrice: boolean
  canSeeCost: boolean
  onClose: () => void
  onSaved: () => void
  onOpenAttachments: (item: JobOrderItem) => void
  onPreviewAttachment: (file: JobOrderItemAttachment, description: string) => void
}) {
  return (
    <Sheet open={!!item} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 border-l border-border bg-card p-0 shadow-2xl sm:max-w-lg"
      >
        {item && (
          <InspectorBody
            key={item.id}
            item={item}
            jobOrder={jobOrder}
            crewRoster={crewRoster}
            globalFxRate={globalFxRate}
            canAdd={canAdd}
            canPrice={canPrice}
            canSeeCost={canSeeCost}
            onClose={onClose}
            onSaved={onSaved}
            onOpenAttachments={onOpenAttachments}
            onPreviewAttachment={onPreviewAttachment}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function InspectorBody({
  item,
  jobOrder,
  crewRoster,
  globalFxRate,
  canAdd,
  canPrice,
  canSeeCost,
  onClose,
  onSaved,
  onOpenAttachments,
  onPreviewAttachment,
}: {
  item: JobOrderItem
  jobOrder: Pick<JobOrder, 'id' | 'currency'>
  crewRoster: JobOrderCrew[]
  globalFxRate: string
  canAdd: boolean
  canPrice: boolean
  canSeeCost: boolean
  onClose: () => void
  onSaved: () => void
  onOpenAttachments: (item: JobOrderItem) => void
  onPreviewAttachment: (file: JobOrderItemAttachment, description: string) => void
}) {
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const catalogSource = useMemo(() => serviceItemLookup(), [])
  const [form, setForm] = useState<InspectorState>(() =>
    buildInspectorState(item, globalFxRate),
  )

  const set = <K extends keyof InspectorState>(key: K, value: InspectorState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const activeCatalog = seenServiceItem(form.serviceItemId) ?? item.service_item
  const pricingType: ServicePricingType = activeCatalog?.pricing_type ?? 'ad_hoc'
  const isFormulaPricing =
    pricingType === 'gt_block_rate' ||
    pricingType === 'fixed_plus_gt_min' ||
    pricingType === 'tiered_gt_flat' ||
    pricingType === 'tiered_gt_hourly' ||
    pricingType === 'custom_formula'
  const attachingCatalog = item.service_item_id === null && form.serviceItemId !== null

  // [Tahap 1] Pratinjau rumus & harga reaktif via /service-items/{id}/price-quote
  const quoteParams = useMemo(() => {
    const p: Record<string, string> = {
      job_order_id: jobOrder.id,
      service_date: form.serviceDate,
    }
    if (form.qty.trim()) p.qty = form.qty.trim()
    if (form.discountPct.trim()) p.discountPct = form.discountPct.trim()
    if (form.dockDaysExcluded.trim()) p.dockDaysExcluded = form.dockDaysExcluded.trim()
    if (form.multiplierPct.trim()) p.multiplierPct = form.multiplierPct.trim()
    if (form.deductionAmount.trim()) p.deductionAmount = form.deductionAmount.trim()
    if (form.deductionNote.trim()) p.deductionNote = form.deductionNote.trim()
    if (form.fpDays.trim()) p.days = form.fpDays.trim()
    if (form.fpTrips.trim()) p.trips = form.fpTrips.trim()
    if (form.fpHours.trim()) p.hours = form.fpHours.trim()
    if (form.fpWays.trim()) p.ways = form.fpWays.trim()
    if (form.fpTugCount.trim()) p.tugCount = form.fpTugCount.trim()
    if (form.fpGt.trim()) p.gt = form.fpGt.trim()
    if (form.fpTradeType) p.tradeType = form.fpTradeType
    if (form.fpExchangeRate.trim()) p.exchangeRate = form.fpExchangeRate.trim()
    return p
  }, [jobOrder.id, form])

  const { data: liveQuote } = useQuery({
    queryKey: ['canvas-inspector-quote', form.serviceItemId, quoteParams],
    enabled: Boolean(form.serviceItemId && form.serviceDate),
    queryFn: async () =>
      (
        await api.get<{ data: PriceQuote }>(
          `/service-items/${form.serviceItemId}/price-quote`,
          { params: quoteParams },
        )
      ).data.data,
  })

  // [Tahap 2] Simpan perubahan item + formula_params ke backend
  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {}
      if (canAdd) {
        if (attachingCatalog) {
          payload.serviceItemId = form.serviceItemId
        }
        payload.description = form.description.trim()
        payload.serviceDate = form.serviceDate
        payload.qty = Number(form.qty) || 1
        payload.crewName = form.crewName.trim() || null
        payload.dockDaysExcluded = form.dockDaysExcluded.trim()
          ? Number(form.dockDaysExcluded)
          : 0
      }

      if (canPrice) {
        const formulaParams: Record<string, unknown> = {}
        const putNum = (k: string, v: string) => {
          if (v.trim() !== '') formulaParams[k] = Number(v.trim())
        }
        putNum('multiplier_pct', form.multiplierPct)
        putNum('deduction_amount', form.deductionAmount)
        if (form.deductionNote.trim()) {
          formulaParams.deduction_note = form.deductionNote.trim()
        }
        putNum('days', form.fpDays)
        putNum('trips', form.fpTrips)
        putNum('hours', form.fpHours)
        putNum('ways', form.fpWays)
        putNum('tug_count', form.fpTugCount)
        putNum('gt', form.fpGt)
        if (form.fpTradeType) formulaParams.trade_type = form.fpTradeType
        putNum('exchange_rate', form.fpExchangeRate)

        payload.formulaParams =
          Object.keys(formulaParams).length > 0 ? formulaParams : null
        payload.handlingFeeMode = form.handlingFeeMode
        if (form.discountPct.trim() !== '') payload.discountPct = form.discountPct.trim()
        if (!attachingCatalog) {
          if (pricingType === 'cost_plus_percent') {
            if (form.cost.trim() !== '') payload.cost = form.cost.trim()
            if (form.feePct.trim() !== '') payload.feePct = form.feePct.trim()
            if (form.costOriginal.trim() !== '') {
              payload.costOriginal = form.costOriginal.trim()
              payload.costCurrency = form.costCurrency.trim() || null
              payload.exchangeRate = form.exchangeRate.trim() || null
            }
          } else if (!isFormulaPricing && form.unitPrice.trim() !== '') {
            payload.unitPrice = form.unitPrice.trim()
          }
          if (form.billingAmount.trim() !== '') {
            payload.billingAmount = form.billingAmount.trim()
          }
        }
      }

      return api.put(`/job-order-items/${item.id}`, payload)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      onSaved()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  return (
    <>
      <SheetHeader className="border-b border-border bg-muted/40 p-5">
        <div className="flex items-center justify-between gap-2 pr-8">
          <Badge variant="outline" className="rounded-full font-mono text-[11px]">
            {activeCatalog?.code ?? 'AD-HOC'}
          </Badge>
          <span className="font-mono text-xs font-semibold text-foreground">
            {jobOrder.currency} {formatAmount(item.billing_amount)}
          </span>
        </div>
        <SheetTitle className="mt-1 text-base font-bold text-foreground">
          {isId ? 'Inspektor Baris & Rumus' : 'Row & Formula Inspector'}
        </SheetTitle>
        <SheetDescription className="truncate text-xs">
          {item.description}
        </SheetDescription>
      </SheetHeader>

      <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
        {/* Preset Tariff Menu & Deskripsi */}
        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
          {canAdd && (
            <>
              <div className="grid gap-1.5">
                <Label>{isId ? 'Preset Tariff Menu' : 'Tariff Menu Preset'}</Label>
                {item.service_item_id !== null ? (
                  <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs">
                    <span className="truncate font-medium text-foreground">
                      {activeCatalog?.code ? `${activeCatalog.code} — ` : ''}
                      {activeCatalog?.name ?? item.service_item_id}
                    </span>
                    <Badge variant="outline" className="ml-2 shrink-0 rounded-full font-mono text-[10px]">
                      {pricingType}
                    </Badge>
                  </div>
                ) : (
                  <SearchableSelect
                    {...catalogSource}
                    clearable
                    value={form.serviceItemId}
                    onChange={(v) => {
                      const picked = seenServiceItem(v)
                      set('serviceItemId', v)
                      if (picked && !form.description) {
                        set('description', picked.name)
                      }
                    }}
                  />
                )}
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="insp-desc">{t('jobSheet.form.description')}</Label>
                <Input
                  id="insp-desc"
                  value={form.description}
                  onChange={(e) => set('description', e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="insp-date">{t('jobSheet.form.serviceDate')}</Label>
                  <Input
                    id="insp-date"
                    type="date"
                    value={form.serviceDate}
                    onChange={(e) => set('serviceDate', e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="insp-qty">{t('jobSheet.form.qty')}</Label>
                  <Input
                    id="insp-qty"
                    type="number"
                    step="0.01"
                    value={form.qty}
                    onChange={(e) => set('qty', e.target.value)}
                  />
                </div>
              </div>
            </>
          )}

          {/* Pemilih Kru dari Roster */}
          <div className="grid gap-1.5">
            <Label htmlFor="insp-crew" className="flex items-center gap-1.5">
              <Users className="size-3.5" />
              {isId ? 'Nama Kru' : 'Crew Name'}
            </Label>
            <Input
              id="insp-crew"
              disabled={!canAdd}
              value={form.crewName}
              onChange={(e) => set('crewName', e.target.value)}
              placeholder={isId ? 'Opsional — pilih atau ketik nama kru' : 'Optional crew name'}
            />
            {canAdd && crewRoster.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {crewRoster.slice(0, 8).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => set('crewName', c.name)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                      form.crewName === c.name
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card hover:bg-muted'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Parameter Formula Maritim: Multiplier %, Deduction, Dock Days, FX */}
        {canPrice && (
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <Label className="flex items-center gap-1.5 font-semibold">
                <Sparkles className="size-3.5" />
                {isId ? 'Parameter Formula & Diskon' : 'Formula Parameters & Multiplier'}
              </Label>
              <div className="flex gap-1">
                {['100', '80', '50'].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => set('multiplierPct', pct)}
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      form.multiplierPct === pct
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card hover:bg-muted'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="insp-mult">Multiplier (%)</Label>
                <Input
                  id="insp-mult"
                  type="number"
                  min={0}
                  max={1000}
                  step="1"
                  value={form.multiplierPct}
                  onChange={(e) => set('multiplierPct', e.target.value)}
                />
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="insp-disc">
                  {isId ? 'Diskon Baris (%)' : 'Line Discount (%)'}
                </Label>
                <Input
                  id="insp-disc"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={form.discountPct}
                  onChange={(e) => set('discountPct', e.target.value)}
                />
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="insp-deduct">
                  {isId ? 'Pengurang (Deduction)' : 'Deduction Amount'}
                </Label>
                <Input
                  id="insp-deduct"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={form.deductionAmount}
                  onChange={(e) => set('deductionAmount', e.target.value)}
                />
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="insp-fx">{isId ? 'Kurs FX' : 'FX Rate'}</Label>
                <Input
                  id="insp-fx"
                  type="number"
                  min={1}
                  step="1"
                  value={form.fpExchangeRate}
                  onChange={(e) => set('fpExchangeRate', e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="insp-deduct-note">
                {isId ? 'Catatan Pengurang (Third-Party Deduction Note)' : 'Deduction Note'}
              </Label>
              <Input
                id="insp-deduct-note"
                placeholder="e.g. Already invoiced to ASL Shipyard"
                value={form.deductionNote}
                onChange={(e) => set('deductionNote', e.target.value)}
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="grid gap-1">
                <Label htmlFor="insp-gt">
                  {isId ? 'GR Kapal' : 'Vessel GR'}
                </Label>
                <Input
                  id="insp-gt"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={liveQuote?.resolved_gt ?? 'auto'}
                  value={form.fpGt}
                  onChange={(e) => set('fpGt', e.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="insp-days">Days</Label>
                <Input
                  id="insp-days"
                  type="number"
                  min={0}
                  value={form.fpDays}
                  onChange={(e) => set('fpDays', e.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="insp-trips">Trips</Label>
                <Input
                  id="insp-trips"
                  type="number"
                  min={0}
                  value={form.fpTrips}
                  onChange={(e) => set('fpTrips', e.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="insp-hours">Hours</Label>
                <Input
                  id="insp-hours"
                  type="number"
                  min={0}
                  step="0.5"
                  value={form.fpHours}
                  onChange={(e) => set('fpHours', e.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="insp-ways">Ways</Label>
                <Input
                  id="insp-ways"
                  type="number"
                  min={1}
                  value={form.fpWays}
                  onChange={(e) => set('fpWays', e.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="insp-tugs">Tugs</Label>
                <Input
                  id="insp-tugs"
                  type="number"
                  min={1}
                  value={form.fpTugCount}
                  onChange={(e) => set('fpTugCount', e.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="insp-dock">Dock Excl.</Label>
                <Input
                  id="insp-dock"
                  type="number"
                  min={0}
                  value={form.dockDaysExcluded}
                  onChange={(e) => set('dockDaysExcluded', e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Handling Fee Mode</Label>
                <Select
                  value={form.handlingFeeMode}
                  onValueChange={(v) => set('handlingFeeMode', v as HandlingFeeMode)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inline">Inline (Cost + Fee)</SelectItem>
                    <SelectItem value="separate_line">Separate Line</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {pricingType === 'cost_plus_percent' && canSeeCost ? (
                <div className="grid gap-1.5">
                  <Label htmlFor="insp-cost">{t('jobSheet.col.cost')}</Label>
                  <Input
                    id="insp-cost"
                    type="number"
                    step="0.01"
                    value={form.cost}
                    onChange={(e) => set('cost', e.target.value)}
                  />
                </div>
              ) : (
                <div className="grid gap-1.5">
                  <Label htmlFor="insp-up">{t('jobSheet.col.unitPrice')}</Label>
                  <Input
                    id="insp-up"
                    type="number"
                    step="0.01"
                    value={form.unitPrice}
                    onChange={(e) => set('unitPrice', e.target.value)}
                  />
                </div>
              )}
            </div>

            {(liveQuote?.formula_text || liveQuote?.billing_amount != null || liveQuote?.resolved_gt) && (
              <div className="rounded-lg border border-border bg-card p-2.5 font-mono text-[11px]">
                {liveQuote.resolved_gt && (
                  <p className="mb-1 text-[10px] text-muted-foreground">
                    {isId ? 'GR Kapal otomatis:' : 'Auto vessel GR:'}{' '}
                    <span className="font-semibold text-foreground">{liveQuote.resolved_gt}</span>
                  </p>
                )}
                {liveQuote.formula_text && (
                  <p className="text-muted-foreground">{liveQuote.formula_text}</p>
                )}
                {liveQuote.billing_amount != null && (
                  <p className="mt-1 font-bold text-foreground">
                    = {jobOrder.currency} {formatAmount(liveQuote.billing_amount)}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Lampiran & Receipt Preview */}
        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <Paperclip className="size-3.5" />
              {t('jobSheet.attachments.title')} ({item.attachments.length})
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-full px-3 text-[11px]"
              onClick={() => onOpenAttachments(item)}
            >
              {isId ? 'Kelola / Unggah' : 'Manage / Upload'}
            </Button>
          </div>
          {item.attachments.length === 0 ? (
            <p className="text-muted-foreground">{t('jobSheet.attachments.none')}</p>
          ) : (
            <ul className="space-y-1.5">
              {item.attachments.map((att) => (
                <li
                  key={att.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5"
                >
                  <span className="truncate font-medium">{att.file_name}</span>
                  {att.can_download !== false && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 rounded-full"
                      onClick={() => onPreviewAttachment(att, item.description)}
                    >
                      <Eye className="size-3.5" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <SheetFooter className="flex flex-row items-center justify-between gap-2 border-t border-border bg-muted/40 p-4 sm:justify-between">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-full"
          onClick={onClose}
        >
          {t('common.close')}
        </Button>

        {(canAdd || canPrice) && (
          <Button
            type="button"
            size="sm"
            className="rounded-full bg-primary px-4 font-semibold text-primary-foreground hover:bg-gold-600"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            <Save className="mr-1.5 size-3.5" />
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        )}
      </SheetFooter>
    </>
  )
}
