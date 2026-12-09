/**
 * ============================================================================
 * @file OverviewSimulator.tsx
 * @description Simulator visual interaktif ("Mode Latihan") untuk alur kerja
 *              PT. AST Port Agency tanpa menyentuh data produksi backend.
 *
 * ALUR KERJA (INTERACTIVE TRAINING SIMULATOR):
 * 1. Tab 1 (`job-order`): Simulasi pendaftaran panggilan kapal tunggal vs
 *    pasangan Tug + Barge (`TB 1000-07 tow MACDOW 5`), pilihan Call Type,
 *    komposisi `Subject` otomatis, dan perubahan status Enquiry -> Departed.
 * 2. Tab 2 (`maritime-pricing`): Simulasi 4 mesin tarif maritim (`gt_block_rate`,
 *    `fixed_plus_gt_min`, `tiered_gt_flat`, `tiered_gt_hourly`) serta konversi
 *    kurs asing IDR->USD, mode handling fee (`inline` vs `separate_line`), & diskon.
 * 3. Tab 3 (`proforma-billing`): Simulasi penerbitan `PROFORMA INVOICE` (tanpa
 *    nomor `AST.INV`), lalu pembuatan Invoice Final dengan `Less: Proforma`
 *    sehingga `Subtotal - Advance = GRAND TOTAL`.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  Anchor,
  Calculator,
  CheckCircle2,
  Compass,
  FileCheck2,
  ReceiptText,
  RotateCcw,
  Ship,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// ============================================================================
// 1. DEFINISI TIPE DATA & SKENARIO SIMULASI (TYPES & CONSTANTS)
// ============================================================================

export type SimulatorTabId = 'job-order' | 'maritime-pricing' | 'proforma-billing'

export interface OverviewSimulatorProps {
  /** Tab aktif terkontrol (opsional). */
  activeTab?: SimulatorTabId
  /** Callback saat tab simulator berganti. */
  onTabChange?: (tab: SimulatorTabId) => void
  /** Callback meluncurkan tur langsung untuk modul terkait. */
  onStartTour?: (tourId: string) => void
}

type SimCallType = 'in' | 'out' | 'in_out' | 'shifting'
type SimJoStatus = 'enquiry' | 'ongoing' | 'departed'
type SimFormulaKind = 'gt_block_rate' | 'fixed_plus_gt_min' | 'tiered_gt_flat' | 'tiered_gt_hourly'

const CALL_TYPE_LABELS: Record<SimCallType, { en: string; id: string; tag: string }> = {
  in: { en: 'Inward', id: 'Masuk (In)', tag: 'In' },
  out: { en: 'Outward', id: 'Keluar (Out)', tag: 'Out' },
  in_out: { en: 'In & Out', id: 'Masuk & Keluar', tag: 'In & Out' },
  shifting: { en: 'Shifting', id: 'Pindah Tambat', tag: 'Shifting' },
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Simulator latihan 3 tab untuk alur Job Order, Tarif Maritim, dan Proforma->Final.
 */
export default function OverviewSimulator({
  activeTab: controlledTab,
  onTabChange,
  onStartTour,
}: OverviewSimulatorProps) {
  // --- A. State Tab Simulator ---
  const { i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id') ?? false
  const [internalTab, setInternalTab] = useState<SimulatorTabId>('job-order')
  const currentTab = controlledTab ?? internalTab

  const handleSelectTab = (tab: SimulatorTabId) => {
    setInternalTab(tab)
    onTabChange?.(tab)
  }

  // --- B. State Tab 1: Job Order + Tug/Barge Lifecycle ---
  const [pairMode, setPairMode] = useState<'single' | 'tug_barge'>('tug_barge')
  const [callType, setCallType] = useState<SimCallType>('in_out')
  const [joStatus, setJoStatus] = useState<SimJoStatus>('enquiry')
  const [followUpNote, setFollowUpNote] = useState('')
  const [followUps, setFollowUps] = useState<string[]>([
    'ETA Batu Ampar anchorage confirmed by Master.',
  ])

  const composedSubject = useMemo(() => {
    const vesselText =
      pairMode === 'tug_barge'
        ? 'TB. 1000-07 / BG. MACDOW 5'
        : 'MV. KEYFIELD JOYFUL'
    return `${vesselText} (${CALL_TYPE_LABELS[callType].tag})`
  }, [pairMode, callType])

  const handleAddFollowUp = () => {
    const trimmed = followUpNote.trim()
    if (!trimmed) return
    setFollowUps((prev) => [trimmed, ...prev])
    setFollowUpNote('')
    toast.success(isId ? 'Simulasi follow-up ditambahkan' : 'Simulated follow-up added')
  }

  const handleResetJoSim = () => {
    setPairMode('tug_barge')
    setCallType('in_out')
    setJoStatus('enquiry')
    setFollowUpNote('')
    setFollowUps(['ETA Batu Ampar anchorage confirmed by Master.'])
  }

  // --- C. State Tab 2: Maritime Tariff & FX Job Sheet ---
  const [formulaKind, setFormulaKind] = useState<SimFormulaKind>('tiered_gt_hourly')
  const [tradeType, setTradeType] = useState<'foreign' | 'domestic'>('foreign')
  const [tugGrt, setTugGrt] = useState<number>(482)
  const [bargeGrt, setBargeGrt] = useState<number>(3850)
  const [hoursOrDays, setHoursOrDays] = useState<number>(3)
  const [dockDaysExcluded, setDockDaysExcluded] = useState<number>(2)
  const [handlingMode, setHandlingMode] = useState<'inline' | 'separate_line'>('separate_line')
  const [discountPct, setDiscountPct] = useState<number>(5)

  const pricingPreview = useMemo(() => {
    const totalGrt = tugGrt + bargeGrt
    let baseUsd: number
    let formulaLine: string

    if (formulaKind === 'gt_block_rate') {
      const billableDays = Math.max(1, hoursOrDays - dockDaysExcluded)
      const blocks = Math.ceil(billableDays / 10)
      baseUsd = Number((totalGrt * 0.12 * blocks).toFixed(2))
      formulaLine = `PORT-DUES: ${totalGrt} GT x $0.12 x ${blocks} block(s) (${billableDays} billable days after ${dockDaysExcluded}d dock exclusion)`
    } else if (formulaKind === 'fixed_plus_gt_min') {
      const raw = 140 + totalGrt * 0.035
      baseUsd = Number(Math.max(185, raw).toFixed(2))
      formulaLine = `PILOTAGE: $140.00 + ($0.035 x ${totalGrt} combined GT) [min $185.00/trip]`
    } else if (formulaKind === 'tiered_gt_flat') {
      baseUsd = totalGrt <= 3500 ? 60 : totalGrt <= 10000 ? 110 : 185
      formulaLine = `VTS-FEE (${totalGrt} GT): Band ${totalGrt <= 3500 ? '<=3,500' : totalGrt <= 10000 ? '3,501–10,000' : '>10,000'} = $${baseUsd.toFixed(2)}`
    } else {
      const effHours = Math.max(2.17, hoursOrDays)
      const tierRateIdr = tradeType === 'foreign'
        ? (bargeGrt <= 3500 ? 3200000 : 4850000)
        : (bargeGrt <= 3500 ? 1650000 : 2500000)
      const fxRate = 16000
      baseUsd = Number(((tierRateIdr * effHours) / fxRate).toFixed(2))
      formulaLine = `ESCORT-TUG (${tradeType.toUpperCase()}, Barge ${bargeGrt} GT): IDR ${tierRateIdr.toLocaleString()} x ${effHours} hrs / 16,000`
    }

    const handlingFee = Number((baseUsd * 0.15).toFixed(2))
    const grossWithFee = baseUsd + handlingFee
    const discountAmount = Number(((grossWithFee * discountPct) / 100).toFixed(2))
    const netTotal = Number((grossWithFee - discountAmount).toFixed(2))

    return { baseUsd, handlingFee, discountAmount, netTotal, formulaLine }
  }, [bargeGrt, discountPct, dockDaysExcluded, formulaKind, hoursOrDays, tradeType, tugGrt])

  // --- D. State Tab 3: Proforma -> Final Invoice w/ Advance Deduction ---
  const [proformaIssued, setProformaIssued] = useState(false)
  const [finalLinked, setFinalLinked] = useState(false)
  const [finalPaid, setFinalPaid] = useState(false)

  const proformaAmount = 4250.0
  const finalSubtotal = 7890.0
  const appliedAdvance = finalLinked ? proformaAmount : 0
  const finalGrandTotal = finalSubtotal - appliedAdvance

  const handleResetBillingSim = () => {
    setProformaIssued(false)
    setFinalLinked(false)
    setFinalPaid(false)
  }

  // --- E. Render Simulator ---
  const tabs: Array<{ id: SimulatorTabId; label: string; icon: typeof Anchor }> = [
    {
      id: 'job-order',
      label: isId ? '1. Job Order Tug+Barge' : '1. Tug+Barge Job Order',
      icon: Anchor,
    },
    {
      id: 'maritime-pricing',
      label: isId ? '2. Tarif Maritim & FX' : '2. Maritime Tariff & FX',
      icon: Calculator,
    },
    {
      id: 'proforma-billing',
      label: isId ? '3. Proforma -> Final' : '3. Proforma -> Final',
      icon: ReceiptText,
    },
  ]

  return (
    <div className="space-y-4">
      {/* Bar Tab Simulator */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon
            const active = currentTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'bg-muted/60 text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>

        {onStartTour && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 rounded-full px-3 text-xs"
            onClick={() =>
              onStartTour(
                currentTab === 'proforma-billing' ? 'tour-finance-flow' : 'tour-ops-flow',
              )
            }
          >
            <Compass className="h-3.5 w-3.5 text-gold-text" />
            {isId ? 'Mulai Tur Langsung' : 'Start Live Tour'}
          </Button>
        )}
      </div>

      {/* TAB 1: Job Order + Tug/Barge */}
      {currentTab === 'job-order' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {isId ? 'Konfigurasi Panggilan Kapal' : 'Vessel Call Configuration'}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 text-xs"
                onClick={handleResetJoSim}
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </Button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPairMode('tug_barge')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  pairMode === 'tug_barge'
                    ? 'border-primary bg-primary/15 font-semibold text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Ship className="h-3.5 w-3.5 text-gold-text" />
                  <span>{isId ? 'Pasangan Tug + Barge' : 'Tug + Towed Barge Pair'}</span>
                </div>
                <p className="mt-0.5 text-[11px] opacity-80">TB. 1000-07 + BG. MACDOW 5</p>
              </button>

              <button
                type="button"
                onClick={() => setPairMode('single')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  pairMode === 'single'
                    ? 'border-primary bg-primary/15 font-semibold text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Anchor className="h-3.5 w-3.5 text-gold-text" />
                  <span>{isId ? 'Kapal Tunggal' : 'Single Vessel'}</span>
                </div>
                <p className="mt-0.5 text-[11px] opacity-80">MV. KEYFIELD JOYFUL</p>
              </button>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {isId ? 'Tipe Kunjungan (Call Type)' : 'Call Type'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(CALL_TYPE_LABELS) as SimCallType[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCallType(key)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      callType === key
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {isId ? CALL_TYPE_LABELS[key].id : CALL_TYPE_LABELS[key].en}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {isId ? 'Siklus Status Job Order' : 'Job Order Lifecycle Stage'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(['enquiry', 'ongoing', 'departed'] as SimJoStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setJoStatus(st)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold capitalize transition-colors',
                      joStatus === st
                        ? 'border-primary bg-secondary text-secondary-foreground ring-1 ring-primary'
                        : 'border-border bg-card text-muted-foreground',
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <Input
                value={followUpNote}
                onChange={(e) => setFollowUpNote(e.target.value)}
                placeholder={isId ? 'Tulis catatan follow-up simulasi...' : 'Type a simulated follow-up note...'}
                className="h-8 text-xs"
              />
              <Button type="button" size="sm" className="h-8 shrink-0 text-xs" onClick={handleAddFollowUp}>
                {isId ? 'Catat' : 'Log'}
              </Button>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <Badge variant="outline" className="font-mono text-[11px]">
                JO-2026-SIM-01
              </Badge>
              <Badge className="capitalize">{joStatus}</Badge>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {isId ? 'Subject Invoice Otomatis' : 'Auto-Composed PDF Subject'}
              </p>
              <p className="mt-0.5 text-sm font-bold text-foreground">{composedSubject}</p>
            </div>
            <div className="border-t border-border pt-2.5">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {isId ? 'Log Tindak Lanjut' : 'Follow-Up Log'}
              </p>
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                {followUps.slice(0, 3).map((note, idx) => (
                  <li key={idx} className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-foreground">
                    {note}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Maritime Tariff & FX Job Sheet */}
      {currentTab === 'maritime-pricing' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 lg:col-span-7">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['gt_block_rate', 'Portdues (GT Block)'],
                  ['fixed_plus_gt_min', 'Pilotage (Fixed+GT)'],
                  ['tiered_gt_flat', 'VTS (3-Band)'],
                  ['tiered_gt_hourly', 'Escort Tug (8-Tier)'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFormulaKind(key)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    formulaKind === key
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground">Tug GRT</span>
                <Input
                  type="number"
                  value={tugGrt}
                  onChange={(e) => setTugGrt(Math.max(100, Number(e.target.value) || 0))}
                  className="h-8 font-mono text-xs"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground">Barge GRT</span>
                <Input
                  type="number"
                  value={bargeGrt}
                  onChange={(e) => setBargeGrt(Math.max(0, Number(e.target.value) || 0))}
                  className="h-8 font-mono text-xs"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground">
                  {formulaKind === 'gt_block_rate'
                    ? isId
                      ? 'Total Hari Berlabuh'
                      : 'Anchorage Days'
                    : isId
                      ? 'Jam / Trip'
                      : 'Hours / Trips'}
                </span>
                <Input
                  type="number"
                  value={hoursOrDays}
                  onChange={(e) => setHoursOrDays(Math.max(1, Number(e.target.value) || 1))}
                  className="h-8 font-mono text-xs"
                />
              </label>
              {formulaKind === 'gt_block_rate' ? (
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">
                    {isId ? 'Hari Dok Dikecualikan' : 'Dock Days Excluded'}
                  </span>
                  <Input
                    type="number"
                    value={dockDaysExcluded}
                    onChange={(e) => setDockDaysExcluded(Math.max(0, Number(e.target.value) || 0))}
                    className="h-8 font-mono text-xs"
                  />
                </label>
              ) : (
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">
                    {isId ? 'Diskon Klien (%)' : 'Discount (%)'}
                  </span>
                  <Input
                    type="number"
                    value={discountPct}
                    onChange={(e) =>
                      setDiscountPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                    }
                    className="h-8 font-mono text-xs"
                  />
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="text-muted-foreground">Trade:</span>
              {(['foreign', 'domestic'] as const).map((tt) => (
                <button
                  key={tt}
                  type="button"
                  onClick={() => setTradeType(tt)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 capitalize',
                    tradeType === tt
                      ? 'border-primary bg-primary/15 font-semibold text-foreground'
                      : 'border-border bg-card text-muted-foreground',
                  )}
                >
                  {tt}
                </button>
              ))}
              <span className="ml-2 text-muted-foreground">Handling:</span>
              {(['inline', 'separate_line'] as const).map((hm) => (
                <button
                  key={hm}
                  type="button"
                  onClick={() => setHandlingMode(hm)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 font-mono text-[11px]',
                    handlingMode === hm
                      ? 'border-primary bg-primary/15 font-semibold text-foreground'
                      : 'border-border bg-card text-muted-foreground',
                  )}
                >
                  {hm}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isId ? 'Pratinjau Rumus & Baris Invoice' : 'Live Formula & Invoice Line Preview'}
            </p>
            <div className="rounded-lg bg-secondary/70 p-2.5 font-mono text-[11px] text-secondary-foreground">
              {pricingPreview.formulaLine}
            </div>

            <div className="space-y-1.5 text-xs">
              {handlingMode === 'separate_line' ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">1. Port / Service Cost</span>
                    <span className="font-mono font-medium">USD {pricingPreview.baseUsd.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between pl-3 text-gold-text">
                    <span>↳ 15% agent handling charges</span>
                    <span className="font-mono font-medium">USD {pricingPreview.handlingFee.toFixed(2)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">1. Inline Cost + 15% Handling</span>
                  <span className="font-mono font-medium">
                    USD {(pricingPreview.baseUsd + pricingPreview.handlingFee).toFixed(2)}
                  </span>
                </div>
              )}
              {discountPct > 0 && (
                <div className="flex justify-between text-destructive">
                  <span>After disc. {discountPct}%</span>
                  <span className="font-mono">- USD {pricingPreview.discountAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-2 font-bold">
                <span>{isId ? 'Estimasi Tagihan' : 'Estimated Billing'}</span>
                <span className="font-mono text-gold-text">
                  USD {pricingPreview.netTotal.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Proforma -> Final Invoice w/ Advance Deduction */}
      {currentTab === 'proforma-billing' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 lg:col-span-6">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {isId ? 'Langkah Simulasi Penagihan' : 'Billing Simulation Steps'}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 text-xs"
                onClick={handleResetBillingSim}
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </Button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    {isId ? 'Langkah 1: Terbitkan Proforma Invoice' : 'Step 1: Issue Proforma Invoice'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {isId
                      ? 'Estimasi uang muka USD 4,250.00 (tanpa nomor AST.INV).'
                      : 'Upfront USD 4,250.00 estimate (no AST.INV counter burned).'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={proformaIssued ? 'secondary' : 'default'}
                  className="shrink-0 rounded-full text-xs"
                  onClick={() => setProformaIssued(true)}
                >
                  {proformaIssued ? (isId ? 'Diterbitkan' : 'Issued') : isId ? 'Terbitkan' : 'Issue'}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    {isId ? 'Langkah 2: Tautkan ke Invoice Final' : 'Step 2: Link Proforma on Final Invoice'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {isId
                      ? 'Potong uang muka USD 4,250.00 dari Subtotal USD 7,890.00.'
                      : 'Deduct USD 4,250.00 advance from USD 7,890.00 Subtotal.'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!proformaIssued}
                  variant={finalLinked ? 'secondary' : 'default'}
                  className="shrink-0 rounded-full text-xs"
                  onClick={() => setFinalLinked(true)}
                >
                  {finalLinked ? (isId ? 'Tertaut' : 'Linked') : isId ? 'Tautkan' : 'Link'}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    {isId ? 'Langkah 3: Terbitkan & Tandai Lunas' : 'Step 3: Issue & Mark Final Paid'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {isId
                      ? 'Menerbitkan nomor 0036/AST.INV/XII/2026 & akui laba.'
                      : 'Assigns 0036/AST.INV/XII/2026 & recognizes revenue.'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!finalLinked}
                  variant={finalPaid ? 'secondary' : 'default'}
                  className="shrink-0 rounded-full text-xs"
                  onClick={() => setFinalPaid(true)}
                >
                  {finalPaid ? (isId ? 'Lunas' : 'Paid') : isId ? 'Lunaskan' : 'Mark Paid'}
                </Button>
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-6">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                <FileCheck2 className="h-4 w-4 text-gold-text" />
                {finalLinked ? 'FINAL INVOICE · 0036/AST.INV/XII/2026' : 'PROFORMA INVOICE (No AST.INV No.)'}
              </span>
              <Badge
                variant={finalPaid ? 'secondary' : 'outline'}
                className={finalPaid ? 'bg-success text-success-foreground' : undefined}
              >
                {finalPaid ? 'PAID' : proformaIssued ? 'PROFORMA ISSUED' : 'DRAFT'}
              </Badge>
            </div>

            <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">SUBTOTAL</span>
                <span className="font-mono font-semibold">USD {finalSubtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-destructive">
                <span>Less: Advance / Proforma</span>
                <span className="font-mono">- USD {appliedAdvance.toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-sm font-bold">
                <span>GRAND TOTAL</span>
                <span className="font-mono text-gold-text">USD {finalGrandTotal.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-secondary/70 p-2.5 text-[11px] text-secondary-foreground">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-text" />
              <span>
                {finalPaid
                  ? isId
                    ? 'Invoice Final lunas dicatat di Laporan Pendapatan, sementara Proforma tetap dikecualikan agar tidak terjadi penghitungan ganda.'
                    : 'Paid Final Invoice is recognized in Revenue Reports while the prior Proforma remains excluded to prevent double counting.'
                  : isId
                    ? 'Jalankan Langkah 1 hingga 3 untuk melihat perpindahan dari Proforma ke Invoice Final.'
                    : 'Walk through Steps 1 to 3 to preview the transition from Proforma to Final Invoice.'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
