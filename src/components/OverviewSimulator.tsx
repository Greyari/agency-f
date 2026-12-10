/**
 * ============================================================================
 * @file OverviewSimulator.tsx
 * @description Simulator visual interaktif ("Mode Latihan") untuk alur kerja
 *              Phase 5 Option B PT. AST Port Agency tanpa menyentuh data produksi.
 *
 * ALUR KERJA (INTERACTIVE TRAINING SIMULATOR):
 * 1. Tab 1 (`vessel-call`): Simulasi mode [ 1 Vessel ] vs [ 2 Vessels (Tug + Barge) ],
 *    auto-fill Companies (Bill To) dari default kapal, dan status
 *    Enquiry -> Appointed -> Ongoing -> Departed.
 * 2. Tab 2 (`live-billing-sheet`): Simulasi 1-Screen Live Billing Sheet dengan
 *    rumus GR (Gross Ton), tombol urut ulang baris Naik/Turun, multi-select Crew
 *    Quick Add, serta sorotan kuning web-only (`.row-revision-changed`).
 * 3. Tab 3 (`installments`): Simulasi Proforma -> Invoice Final dengan potongan
 *    uang muka dan pencatatan pembayaran bertahap fleksibel (50% DP atau 3+ termin)
 *    yang otomatis memperbarui `Paid Amount`, `Balance Due`, dan status `PAID`.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  Anchor,
  ArrowDown,
  ArrowUp,
  Calculator,
  CheckCircle2,
  Compass,
  FileCheck2,
  Plus,
  ReceiptText,
  RotateCcw,
  Ship,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

export type SimulatorTabId = 'vessel-call' | 'live-billing-sheet' | 'installments'

export interface OverviewSimulatorProps {
  /** Tab aktif terkontrol (opsional). */
  activeTab?: SimulatorTabId
  /** Callback saat tab simulator berganti. */
  onTabChange?: (tab: SimulatorTabId) => void
  /** Callback meluncurkan tur langsung untuk modul terkait. */
  onStartTour?: (tourId: string) => void
}

type SimCallType = 'in' | 'out' | 'in_out' | 'shifting'
type SimCallStatus = 'enquiry' | 'appointed' | 'ongoing' | 'departed'

interface SimSheetRow {
  id: string
  description: string
  formula: string
  amount: number
  changedSinceRev: boolean
}

const INITIAL_SHEET_ROWS: SimSheetRow[] = [
  {
    id: 'r1',
    description: 'Agency Fees (Tug + Barge)',
    formula: 'Fixed tariff — Section I',
    amount: 900.0,
    changedSinceRev: false,
  },
  {
    id: 'r2',
    description: 'Pilotage & Escort Tug (GR 4,332)',
    formula: '4,332 GR (Gross Ton) x 2.17 hrs/way (Foreign)',
    amount: 1420.0,
    changedSinceRev: true,
  },
  {
    id: 'r3',
    description: 'Portdues (10d Block, 2d Dock Excluded)',
    formula: '4,332 GR (Gross Ton) x $0.12 x 1 block',
    amount: 519.84,
    changedSinceRev: false,
  },
]

const SIM_CREW = ['Capt. Dmitry Ivanov', 'Ch. Eng Alexey Petrov', 'Bosun Wayan Sudarma']

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Simulator latihan 3 tab untuk Vessel Calls, Live Billing Sheet, dan Cicilan.
 */
export default function OverviewSimulator({
  activeTab: controlledTab,
  onTabChange,
  onStartTour,
}: OverviewSimulatorProps) {
  // --- A. State Tab Simulator ---
  const { i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id') ?? false
  const [internalTab, setInternalTab] = useState<SimulatorTabId>('vessel-call')
  const currentTab = controlledTab ?? internalTab

  const handleSelectTab = (tab: SimulatorTabId) => {
    setInternalTab(tab)
    onTabChange?.(tab)
  }

  // --- B. State Tab 1: Vessel Call (Option B 1 Vessel vs 2 Vessels + Appointed) ---
  const [vesselMode, setVesselMode] = useState<'single' | 'tug_barge'>('tug_barge')
  const [callType, setCallType] = useState<SimCallType>('in_out')
  const [callStatus, setCallStatus] = useState<SimCallStatus>('appointed')

  const primaryGr = vesselMode === 'tug_barge' ? 482 : 3420
  const bargeGr = vesselMode === 'tug_barge' ? 3850 : 0
  const combinedGr = primaryGr + bargeGr
  const autoCompany =
    vesselMode === 'tug_barge'
      ? 'PT. McConnell Dowell Services (Attn: Ops Desk)'
      : 'KEYFIELD OFFSHORE SDN BHD (Attn: Marine Dept)'
  const composedSubject = useMemo(() => {
    const label =
      vesselMode === 'tug_barge' ? 'TB. 1000-07 / BG. MACDOW 5' : 'MV. KEYFIELD JOYFUL'
    const tag =
      callType === 'in'
        ? 'In'
        : callType === 'out'
          ? 'Out'
          : callType === 'in_out'
            ? 'In & Out'
            : 'Shifting'
    return `${label} (${tag})`
  }, [vesselMode, callType])

  // --- C. State Tab 2: 1-Screen Live Billing Sheet (Reorder + Crew Batch + Yellow Diff) ---
  const [sheetRows, setSheetRows] = useState<SimSheetRow[]>(INITIAL_SHEET_ROWS)
  const [selectedCrew, setSelectedCrew] = useState<string[]>(['Capt. Dmitry Ivanov', 'Ch. Eng Alexey Petrov'])

  const moveRow = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= sheetRows.length) return
    setSheetRows((prev) => {
      const copy = [...prev]
      const [item] = copy.splice(index, 1)
      copy.splice(nextIdx, 0, item)
      return copy
    })
  }

  const toggleCrew = (name: string) => {
    setSelectedCrew((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    )
  }

  const handleBatchAddCrew = () => {
    if (selectedCrew.length === 0) return
    const newRows: SimSheetRow[] = selectedCrew.map((name, i) => ({
      id: `crew-${Date.now()}-${i}`,
      description: `Crew Handling & Shorepass — ${name}`,
      formula: 'Section II · Crewing Formality (New since Rev 1)',
      amount: 120.0,
      changedSinceRev: true,
    }))
    setSheetRows((prev) => [...prev, ...newRows])
    toast.success(
      isId
        ? `${newRows.length} baris kru ditambahkan & ditandai kuning`
        : `${newRows.length} crew rows added & highlighted yellow`,
    )
  }

  const handleResetSheet = () => {
    setSheetRows(INITIAL_SHEET_ROWS)
    setSelectedCrew(['Capt. Dmitry Ivanov', 'Ch. Eng Alexey Petrov'])
  }

  const sheetTotal = useMemo(
    () => sheetRows.reduce((sum, r) => sum + r.amount, 0),
    [sheetRows],
  )

  // --- D. State Tab 3: Proforma & Flexible Installment Payments ---
  const invoiceTotal = 5000.0
  const [payments, setPayments] = useState<Array<{ id: string; label: string; amount: number }>>([
    { id: 'p1', label: 'Installment #1 (50% DP)', amount: 2500.0 },
  ])

  const paidAmount = useMemo(
    () => payments.reduce((sum, p) => sum + p.amount, 0),
    [payments],
  )
  const balanceDue = Math.max(0, invoiceTotal - paidAmount)
  const simInvoiceStatus = balanceDue <= 0 ? 'PAID' : 'SENT'

  const recordSimPayment = (label: string, amount: number) => {
    if (balanceDue <= 0) return
    const applied = Math.min(balanceDue, amount)
    setPayments((prev) => [...prev, { id: `p-${Date.now()}`, label, amount: applied }])
  }

  // --- E. Render Simulator ---
  const tabs: Array<{ id: SimulatorTabId; label: string; icon: typeof Anchor }> = [
    {
      id: 'vessel-call',
      label: isId ? '1. Kapal & Bill To' : '1. Vessel & Call Setup',
      icon: Anchor,
    },
    {
      id: 'live-billing-sheet',
      label: isId ? '2. Live Billing Sheet' : '2. Live Billing Sheet',
      icon: Calculator,
    },
    {
      id: 'installments',
      label: isId ? '3. Cicilan Fleksibel' : '3. Installment Ledger',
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
                currentTab === 'installments' ? 'tour-finance-flow' : 'tour-ops-flow',
              )
            }
          >
            <Compass className="h-3.5 w-3.5 text-foreground" />
            {isId ? 'Mulai Tur Langsung' : 'Start Live Tour'}
          </Button>
        )}
      </div>

      {/* TAB 1: Vessel-Centered Call Setup & Appointed Lifecycle */}
      {currentTab === 'vessel-call' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4 lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isId ? 'Mode Kapal & Status Panggilan' : 'Vessel Mode & Call Lifecycle'}
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setVesselMode('single')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  vesselMode === 'single'
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Anchor className="h-3.5 w-3.5" />
                  <span>[ 1 Vessel ]</span>
                </div>
                <p className="mt-0.5 text-[11px] opacity-80">MV. KEYFIELD JOYFUL · 3,420 GR</p>
              </button>

              <button
                type="button"
                onClick={() => setVesselMode('tug_barge')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  vesselMode === 'tug_barge'
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Ship className="h-3.5 w-3.5" />
                  <span>[ 2 Vessels (Tug + Barge) ]</span>
                </div>
                <p className="mt-0.5 text-[11px] opacity-80">TB. 1000-07 (482) + MACDOW 5 (3,850)</p>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['in', 'out', 'in_out', 'shifting'] as SimCallType[]).map((ct) => (
                <button
                  key={ct}
                  type="button"
                  onClick={() => setCallType(ct)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium uppercase transition-colors',
                    callType === ct
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  {ct.replace('_', ' & ')}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['enquiry', 'appointed', 'ongoing', 'departed'] as SimCallStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setCallStatus(st)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-semibold capitalize transition-colors',
                    callStatus === st
                      ? 'border-primary bg-secondary text-foreground ring-1 ring-primary'
                      : 'border-border bg-card text-muted-foreground',
                  )}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <Badge variant="outline" className="font-mono text-[11px]">
                {combinedGr.toLocaleString()} GR (Gross Ton)
              </Badge>
              <Badge className="capitalize">{callStatus}</Badge>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {isId ? 'Auto-Isi Perusahaan (Bill To)' : 'Auto-Filled Companies (Bill To)'}
              </p>
              <p className="mt-0.5 text-xs font-semibold text-foreground">{autoCompany}</p>
            </div>
            <div className="border-t border-border pt-2.5">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {isId ? 'Subject PDF Otomatis' : 'Auto-Composed PDF Subject'}
              </p>
              <p className="mt-0.5 text-sm font-bold text-foreground">{composedSubject}</p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 1-Screen Live Billing Sheet (Reorder + Crew Multi-Select + Yellow Diff) */}
      {currentTab === 'live-billing-sheet' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-foreground">
                  {isId ? 'Live Billing Sheet (Urut Ulang & Sorotan Kuning)' : 'Live Billing Sheet (Reorder & Yellow Diff)'}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {isId
                    ? 'Baris kuning menandakan item baru/berubah sejak Revisi 1 (hanya tampil di web).'
                    : 'Yellow rows indicate items added or edited since Revision 1 (web UI only).'}
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1 rounded-full text-xs" onClick={handleResetSheet}>
                <RotateCcw className="h-3 w-3" />
                Reset
              </Button>
            </div>

            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {sheetRows.map((row, idx) => (
                <div
                  key={row.id}
                  className={cn(
                    'flex items-center justify-between gap-3 px-3 py-2.5 text-xs',
                    row.changedSinceRev && 'row-revision-changed',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono text-[11px] text-muted-foreground">{idx + 1}.</span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{row.description}</p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">{row.formula}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono font-semibold text-foreground">
                      USD {row.amount.toFixed(2)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 rounded-full"
                      disabled={idx === 0}
                      onClick={() => moveRow(idx, -1)}
                      aria-label="Move up"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 rounded-full"
                      disabled={idx === sheetRows.length - 1}
                      onClick={() => moveRow(idx, 1)}
                      aria-label="Move down"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-border pt-2 text-xs font-bold">
              <span>{isId ? 'Total Live Billing Sheet' : 'Live Billing Sheet Total'}</span>
              <span className="font-mono text-sm">USD {sheetTotal.toFixed(2)}</span>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 lg:col-span-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Users className="h-4 w-4" />
              <span>{isId ? 'Tambah Cepat dari Daftar Kru' : 'Crew Roster Quick-Add'}</span>
            </div>
            <div className="space-y-1.5">
              {SIM_CREW.map((crew) => {
                const checked = selectedCrew.includes(crew)
                return (
                  <label
                    key={crew}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCrew(crew)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span className="truncate">{crew}</span>
                  </label>
                )
              })}
            </div>
            <Button
              type="button"
              size="sm"
              className="w-full gap-1.5 rounded-full text-xs"
              disabled={selectedCrew.length === 0}
              onClick={handleBatchAddCrew}
            >
              <Plus className="h-3.5 w-3.5" />
              {isId
                ? `Tambah ${selectedCrew.length} Baris Kru`
                : `Generate ${selectedCrew.length} Crew Rows`}
            </Button>
          </div>
        </div>
      )}

      {/* TAB 3: Flexible Installment Payments Ledger */}
      {currentTab === 'installments' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 lg:col-span-6">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {isId ? 'Catat Pembayaran Bertahap' : 'Record Flexible Installments'}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 text-xs"
                onClick={() =>
                  setPayments([{ id: 'p1', label: 'Installment #1 (50% DP)', amount: 2500.0 }])
                }
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </Button>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={balanceDue <= 0}
                className="rounded-full text-xs"
                onClick={() => recordSimPayment('Installment #2 (30% Progress)', 1500.0)}
              >
                + USD 1,500.00 (30%)
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={balanceDue <= 0}
                className="rounded-full text-xs"
                onClick={() => recordSimPayment('Final Settlement', balanceDue)}
              >
                + {isId ? 'Lunasi Sisa' : 'Settle Remaining Balance'}
              </Button>
            </div>

            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">{p.label}</span>
                  <span className="font-mono font-semibold">USD {p.amount.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-6">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                <FileCheck2 className="h-4 w-4" />
                0036/AST.INV/XII/2026
              </span>
              <Badge
                variant={simInvoiceStatus === 'PAID' ? 'secondary' : 'outline'}
                className={
                  simInvoiceStatus === 'PAID' ? 'bg-success text-success-foreground' : undefined
                }
              >
                {simInvoiceStatus}
              </Badge>
            </div>

            <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">GRAND TOTAL</span>
                <span className="font-mono font-semibold">USD {invoiceTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-success">
                <span>{isId ? 'Terbayar' : 'Paid Amount'}</span>
                <span className="font-mono font-semibold">- USD {paidAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-sm font-bold">
                <span>{isId ? 'Sisa Tagihan' : 'Balance Due'}</span>
                <span className="font-mono">USD {balanceDue.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-secondary p-2.5 text-[11px] text-secondary-foreground">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {simInvoiceStatus === 'PAID'
                  ? isId
                    ? 'Sisa tagihan 0 — status invoice otomatis berubah menjadi PAID.'
                    : 'Balance due reached 0 — invoice status transitioned automatically to PAID.'
                  : isId
                    ? 'Klik tombol pembayaran di kiri untuk menyimulasikan 2 atau 3+ termin cicilan.'
                    : 'Use the payment buttons on the left to simulate 2 or 3+ partial installments.'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
