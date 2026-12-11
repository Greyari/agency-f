/**
 * ============================================================================
 * @file InvoiceWorkspacePage.tsx
 * @description Halaman tunggal pembuatan & penyuntingan Invoice mengikuti format
 *              dokumen resmi PT. Awak Samudera Transportasi (Excel/PDF):
 *              - Layout 2 kolom: Lembar Kertas Invoice di atas Kanvas (kiri) +
 *                Panel Katalog Daftar Tarif sticky di kanan (tanpa scroll bawah).
 *              - Header: Input `Invoice No.` di atas `Date` & `Subject`, plus bar
 *                versi (`v1`, `v2`, `v3`, ...).
 *              - Kolom dokumen: `No` (drag-and-drop reorder) | `Date` |
 *                `Description` (catatan baris, `after disc. X%`, sub-baris per kru
 *                dari Daftar Kru Kapal) | `Amount (USD)`.
 *              - Klik kanan (`context menu`) pada baris untuk: Tunjukkan/Sembunyikan
 *                Rumus, Tambah/Edit Catatan, Atur Diskon Baris (%), Pilih Kru Kapal,
 *                Tambah 1 Baris di Atas/Bawah, dan Hapus Baris.
 * ============================================================================
 */

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Anchor,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calculator,
  Check,
  CheckCircle2,
  Download,
  GitBranch,
  GripVertical,
  MessageSquareText,
  Minus,
  Pencil,
  Percent,
  Plus,
  Save,
  Search,
  Send,
  Ship,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { api } from '@/api/client'
import InvoiceTreeCanvas from './InvoiceTreeCanvas'
import { downloadFile } from '@/lib/download'
import { getErrorMessage } from '@/lib/errors'
import { invoiceStatusVariant } from '@/lib/invoices'
import { useCan } from '@/store/auth'
import type {
  Invoice,
  JobOrder,
  JobOrderCrew,
  Paginated,
  QuotationSection,
  ServiceItem,
} from '@/types'
import PageHeader from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import {
  SECTION_TITLES,
  evaluateSafeFormulaExpression,
  getEffectiveEscortTiers,
  getEffectiveVtsTiers,
  getGeneralUsdPrice,
  hasMultiplier,
  isFormulaItem,
  readMultiplierPct,
} from '@/pages/reference/tariffStructure'

// ============================================================================
// 1. TIPE BARIS, SUB-BARIS KRU & KALKULATOR (TYPES & CALCULATORS)
// ============================================================================

interface CrewSubRow {
  uid: string
  date: string
  crewName: string
  amount: number
}

interface DraftLine {
  uid: string
  serviceItem?: ServiceItem | null
  categoryId?: string | null
  isCrewItem: boolean
  serviceDate: string
  description: string
  rowNote: string
  showNoteEditor: boolean
  discountPct: number
  showDiscountEditor: boolean
  showFormula: boolean
  /** Sub-baris per kru (seperti format Excel AST: 1 baris per nama kru + tanggal + USD) */
  crewSubRows: CrewSubRow[]
  qty: number
  unitPrice: number
  days: number
  dockDaysExcluded: number
  trips: number
  hours: number
  multiplierPct: number
  actualCost: number
  exchangeRate: number
  rawAmount: number
  amount: number
  formulaText: string
}

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
const todayIso = () => new Date().toISOString().slice(0, 10)

function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0
  return `USD ${safe.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function parseGt(raw?: string | number | null): number {
  if (raw === null || raw === undefined || raw === '') return 0
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0
  const text = String(raw).trim()
  if (text.includes('+')) {
    return text.split('+').reduce((sum, part) => sum + parseGt(part), 0)
  }
  const normalized = text.replace(/,/g, '').replace(/[^0-9.]/g, '')
  const n = Number(normalized)
  return Number.isFinite(n) ? n : 0
}

function resolveCallGt(
  primaryGt: number,
  secondaryGt: number,
  config?: Record<string, unknown> | null,
): number {
  const combine = (config?.combine_tug_barge ?? true) !== false
  if (primaryGt > 0) {
    return combine && secondaryGt > 0 ? primaryGt + secondaryGt : primaryGt
  }
  return secondaryGt > 0 ? secondaryGt : 0
}

function applyRowDiscount(rawAmount: number, discountPct: number): number {
  const pct = Math.min(100, Math.max(0, Number.isFinite(discountPct) ? discountPct : 0))
  const after = rawAmount * (1 - pct / 100)
  return Math.round(after * 100) / 100
}

function recomputeLine(
  line: DraftLine,
  primaryGt: number,
  secondaryGt = 0,
  vesselLoa = 70,
): DraftLine {
  const pct = Math.min(100, Math.max(0, Number.isFinite(line.discountPct) ? line.discountPct : 0))
  const discNote = pct > 0 ? ` (after disc. ${pct}%)` : ''

  // Jika memiliki sub-baris kru (banyak kru ke bawah seperti Excel), total baris = jumlah semua sub-baris kru, lalu diskon dihitung dari total menu
  if (line.crewSubRows.length > 0) {
    const updatedSubs = line.crewSubRows.map((sub) => ({
      ...sub,
      amount: Number.isFinite(sub.amount) ? sub.amount : line.unitPrice,
    }))
    const rawSum = Math.round(updatedSubs.reduce((acc, s) => acc + s.amount, 0) * 100) / 100
    const totalAfterDisc = applyRowDiscount(rawSum, pct)
    return {
      ...line,
      qty: updatedSubs.length,
      crewSubRows: updatedSubs,
      rawAmount: rawSum,
      amount: totalAfterDisc,
      formulaText: `${updatedSubs.length} kru (Total ${formatUsd(rawSum)})${discNote} = ${formatUsd(totalAfterDisc)}`,
    }
  }

  const item = line.serviceItem
  if (!item) {
    const qty = Math.max(0, Number.isFinite(line.qty) ? line.qty : 1)
    const unit = Math.max(0, Number.isFinite(line.unitPrice) ? line.unitPrice : 0)
    const raw = Math.round(qty * unit * 100) / 100
    const finalAmt = applyRowDiscount(raw, pct)
    return {
      ...line,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `${qty} × ${formatUsd(unit)}${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  const cfg = item.formula_config ?? {}
  const usdRow = getGeneralUsdPrice(item)
  const gt = resolveCallGt(primaryGt, secondaryGt, cfg)
  const defaultMultPct = hasMultiplier(item) ? Number(readMultiplierPct(cfg)) : 100
  const multPct =
    Number.isFinite(line.multiplierPct) && line.multiplierPct >= 0
      ? line.multiplierPct
      : defaultMultPct
  const mult = multPct / 100

  if (item.pricing_type === 'fixed_unit' || item.pricing_type === 'ad_hoc') {
    const qty = Math.max(0, Number.isFinite(line.qty) ? line.qty : 1)
    const unit = Math.max(0, Number.isFinite(line.unitPrice) ? line.unitPrice : 0)
    const raw = Math.round(qty * unit * 100) / 100
    const finalAmt = applyRowDiscount(raw, pct)
    return {
      ...line,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `${qty} × ${formatUsd(unit)}${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  if (item.pricing_type === 'cost_plus_percent') {
    const feePct = Number(item.default_fee_pct ?? 15)
    const cost = Math.max(0, Number.isFinite(line.actualCost) ? line.actualCost : 0)
    const fee = Math.round(cost * (feePct / 100) * 100) / 100
    const raw = Math.round((cost + fee) * 100) / 100
    const finalAmt = applyRowDiscount(raw, pct)
    return {
      ...line,
      unitPrice: raw,
      qty: 1,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `Tagihan ${formatUsd(cost)} + ${feePct}% handling (${formatUsd(fee)})${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  if (item.pricing_type === 'fixed_plus_gt_min') {
    const fixed = Number(cfg.fixed_fee ?? 106)
    const varR = Number(cfg.var_rate ?? usdRow?.unit_price ?? 0.037)
    const minTrip = Number(cfg.min_per_trip ?? 185)
    const trips = Math.max(1, Number.isFinite(line.trips) ? line.trips : 2)
    const rawPerTrip = (fixed + gt * varR) * mult
    const perTrip = Math.max(minTrip, rawPerTrip)
    const raw = Math.round(perTrip * trips * 100) / 100
    const finalAmt = applyRowDiscount(raw, pct)
    const minNote = rawPerTrip < minTrip ? ` [min US$${minTrip.toFixed(2)}/trip]` : ''
    return {
      ...line,
      qty: trips,
      unitPrice: Math.round(perTrip * 100) / 100,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `Fixed: ${trips} × US$${fixed.toFixed(2)} × ${multPct}% + Var: ${trips} × ${gt.toLocaleString('de-DE')} GR (Gross Ton) × US$${varR} × ${multPct}%${minNote}${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  if (item.pricing_type === 'gt_block_rate') {
    const period = Math.max(1, Number(cfg.period_days ?? 10))
    const rate = Number(cfg.rate_per_gt ?? usdRow?.unit_price ?? 0.11)
    const days = Math.max(1, Number.isFinite(line.days) ? line.days : period)
    const dockExcl = Math.max(0, Number.isFinite(line.dockDaysExcluded) ? line.dockDaysExcluded : 0)
    const billableDays = Math.max(1, days - dockExcl)
    const blocks = Math.max(1, Math.ceil(billableDays / period))
    const raw = Math.round(blocks * gt * rate * mult * 100) / 100
    const finalAmt = applyRowDiscount(raw, pct)
    const dockNote = dockExcl > 0 ? ` - ${dockExcl}h dock` : ''
    return {
      ...line,
      qty: blocks,
      unitPrice: Math.round(gt * rate * mult * 100) / 100,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `${blocks} blok (${days}h${dockNote} ÷ ${period}h) × ${gt.toLocaleString('de-DE')} GR (Gross Ton) × US$${rate} × ${multPct}%${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  if (item.pricing_type === 'tiered_gt_flat') {
    const tiers = getEffectiveVtsTiers(item)
    const idx = tiers.findIndex((t) => gt >= t.min_gt && (t.max_gt === null || gt <= t.max_gt))
    const tier = idx >= 0 ? tiers[idx] : tiers[0]
    const rate = Number(tier?.foreign_rate ?? 20)
    const qty = Math.max(1, Number.isFinite(line.qty) ? line.qty : 1)
    const raw = Math.round(rate * qty * mult * 100) / 100
    const finalAmt = applyRowDiscount(raw, pct)
    return {
      ...line,
      unitPrice: rate,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `${gt.toLocaleString('de-DE')} GR (Gross Ton) → Schedule ${['I', 'II', 'III'][idx >= 0 ? idx : 0]} (${tier?.label}) : ${qty} × ${formatUsd(rate)} × ${multPct}%${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  if (item.pricing_type === 'tiered_gt_hourly') {
    const minH = Number(cfg.min_hours_per_way ?? 2.17)
    const hours = Math.max(minH, Number.isFinite(line.hours) ? line.hours : minH)
    const fx = Math.max(1, Number.isFinite(line.exchangeRate) ? line.exchangeRate : 14000)
    const tiers = getEffectiveEscortTiers(item)
    const tier =
      tiers.find((t) => gt >= t.min_gt && (t.max_gt === null || gt <= t.max_gt)) ?? tiers[0]
    const idr = (hours * tier.foreign_fixed + hours * tier.foreign_var * gt) * mult
    const raw = Math.round((idr / fx) * 100) / 100
    const finalAmt = applyRowDiscount(raw, pct)
    return {
      ...line,
      qty: hours,
      unitPrice: Math.round((raw / hours) * 100) / 100,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `(${hours}j × Rp ${tier.foreign_fixed.toLocaleString('de-DE')} + ${hours}j × Rp ${tier.foreign_var} × ${gt.toLocaleString('de-DE')} GR) × ${multPct}% = Rp ${Math.round(idr).toLocaleString('de-DE')} ÷ Kurs ${fx.toLocaleString('de-DE')}${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  if (item.pricing_type === 'custom_formula') {
    const expr = typeof cfg.expression === 'string' ? cfg.expression.trim() : ''
    const evaluated = expr
      ? evaluateSafeFormulaExpression(expr, {
          gt,
          gr: gt,
          hari: line.days || 1,
          days: line.days || 1,
          trip: line.trips || 1,
          trips: line.trips || 1,
          jam: line.hours || 1,
          hours: line.hours || 1,
          qty: line.qty || 1,
          loa: vesselLoa > 0 ? vesselLoa : 70,
        })
      : null
    const raw =
      evaluated !== null && evaluated >= 0 ? Math.round(evaluated * mult * 100) / 100 : 0
    const finalAmt = applyRowDiscount(raw, pct)
    return {
      ...line,
      unitPrice: raw,
      rawAmount: raw,
      amount: finalAmt,
      formulaText: `${expr || 'Rumus belum diisi'} (GR=${gt.toLocaleString('de-DE')})${discNote} = ${formatUsd(finalAmt)}`,
    }
  }

  return line
}

function createLineFromServiceItem(
  item: ServiceItem,
  primaryGt: number,
  secondaryGt = 0,
  vesselLoa = 70,
): DraftLine {
  const usdRow = getGeneralUsdPrice(item)
  const unitPrice = usdRow?.unit_price != null ? Number(usdRow.unit_price) : 0
  const cfg = item.formula_config ?? {}
  const defaultMultPct = hasMultiplier(item) ? Number(readMultiplierPct(cfg)) : 100
  const base: DraftLine = {
    uid: uid(),
    serviceItem: item,
    categoryId: item.category_id,
    isCrewItem: item.quotation_section === 'II',
    serviceDate: todayIso(),
    description: item.name,
    rowNote: '',
    showNoteEditor: false,
    discountPct: 0,
    showDiscountEditor: false,
    showFormula: isFormulaItem(item),
    crewSubRows: [],
    qty: 1,
    unitPrice,
    days: Number(cfg.period_days ?? 10),
    dockDaysExcluded: 0,
    trips: 2,
    hours: Number(cfg.min_hours_per_way ?? 2.17),
    multiplierPct: defaultMultPct,
    actualCost: 0,
    exchangeRate: 14000,
    rawAmount: unitPrice,
    amount: unitPrice,
    formulaText: '',
  }
  return recomputeLine(base, primaryGt, secondaryGt, vesselLoa)
}

function createBlankLine(): DraftLine {
  return {
    uid: uid(),
    serviceItem: null,
    categoryId: null,
    isCrewItem: false,
    serviceDate: todayIso(),
    description: 'Layanan tambahan',
    rowNote: '',
    showNoteEditor: false,
    discountPct: 0,
    showDiscountEditor: false,
    showFormula: false,
    crewSubRows: [],
    qty: 1,
    unitPrice: 0,
    days: 1,
    dockDaysExcluded: 0,
    trips: 1,
    hours: 1,
    multiplierPct: 100,
    actualCost: 0,
    exchangeRate: 14000,
    rawAmount: 0,
    amount: 0,
    formulaText: '1 × USD 0,00 = USD 0,00',
  }
}

// ============================================================================
// 2. KOMPONEN UTAMA (INVOICE WORKSPACE PAGE)
// ============================================================================

export default function InvoiceWorkspacePage() {
  const { id } = useParams<{ id: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const canManage = useCan('invoices.manage')
  const canIssue = useCan('invoices.issue')

  const isExisting = Boolean(id)
  const paramJobOrderId = searchParams.get('jobOrderId') ?? ''

  const [callSearch, setCallSearch] = useState('')
  const [tariffSearch, setTariffSearch] = useState('')
  const [tariffSection, setTariffSection] = useState<'all' | QuotationSection>('all')
  const [openCrewRowUid, setOpenCrewRowUid] = useState<string | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const [rowContextMenu, setRowContextMenu] = useState<{
    x: number
    y: number
    lineUid: string
    index: number
  } | null>(null)

  const [manualInvoiceNo, setManualInvoiceNo] = useState('')
  const [invoiceDate, setInvoiceDate] = useState(todayIso)
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([])
  const [hydratedId, setHydratedId] = useState<string | null>(null)
  const [pdfBusy, setPdfBusy] = useState(false)

  // Tutup menu klik kanan saat klik di luar atau tekan Escape
  useEffect(() => {
    if (!rowContextMenu) return
    const close = () => setRowContextMenu(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [rowContextMenu])

  // [Tahap 1] Muat invoice eksisting jika membuka `/invoices/:id`
  const {
    data: invoice,
    isLoading: invLoading,
    isError: invError,
    refetch: refetchInv,
  } = useQuery({
    queryKey: ['invoices', 'detail', id],
    enabled: isExisting,
    queryFn: async () => (await api.get<{ data: Invoice }>(`/invoices/${id}`)).data.data,
  })

  const effectiveJobOrderId = invoice?.job_order_id ?? paramJobOrderId

  // [Tahap 2] Muat detail Kunjungan Kapal & Daftar Kru Kapal
  const { data: selectedJobOrder, isLoading: joLoading } = useQuery({
    queryKey: ['job-orders', 'detail', effectiveJobOrderId],
    enabled: Boolean(effectiveJobOrderId),
    queryFn: async () =>
      (await api.get<{ data: JobOrder }>(`/job-orders/${effectiveJobOrderId}`)).data.data,
  })

  const { data: vesselCrew = [] } = useQuery({
    queryKey: ['job-order-crew', effectiveJobOrderId],
    enabled: Boolean(effectiveJobOrderId),
    queryFn: async () =>
      (await api.get<{ data: JobOrderCrew[] }>(`/job-orders/${effectiveJobOrderId}/crew`)).data
        .data,
  })

  const { data: callInvoices = [] } = useQuery({
    queryKey: ['invoices', 'by-job-order', effectiveJobOrderId],
    enabled: Boolean(effectiveJobOrderId),
    queryFn: async () => {
      const res = await api.get<Paginated<Invoice>>('/invoices', {
        params: { job_order_id: effectiveJobOrderId, limit: 100 },
      })
      return res.data.data
    },
  })

  const [viewMode, setViewMode] = useState<'canvas' | 'edit'>(() =>
    searchParams.get('view') === 'canvas' ? 'canvas' : 'edit',
  )

  // [Tahap 3] Muat daftar Kunjungan Kapal untuk Step 1 pemilihan kapal
  const { data: callsPage, isLoading: callsLoading } = useQuery({
    queryKey: ['job-orders', { picker: true, search: callSearch }],
    enabled: !isExisting && !paramJobOrderId,
    queryFn: async () =>
      (
        await api.get<Paginated<JobOrder>>('/job-orders', {
          params: { perPage: 30, search: callSearch || undefined },
        })
      ).data,
  })

  // [Tahap 4] Muat Master Daftar Tarif (USD) untuk panel sticky di kanan
  const { data: catalogItems = [] } = useQuery({
    queryKey: ['service-items', { includePrices: true }],
    queryFn: async () =>
      (
        await api.get<{ data: ServiceItem[] }>('/service-items', {
          params: { includePrices: 1 },
        })
      ).data.data,
  })

  const primaryGt = useMemo(
    () =>
      parseGt(
        selectedJobOrder?.vessel?.grt_numeric ??
          selectedJobOrder?.vessel?.grt ??
          invoice?.job_order?.vessel?.grt_numeric ??
          invoice?.job_order?.vessel?.grt,
      ),
    [selectedJobOrder, invoice],
  )
  const secondaryGt = useMemo(
    () =>
      parseGt(
        selectedJobOrder?.secondary_vessel?.grt_numeric ??
          selectedJobOrder?.secondary_vessel?.grt,
      ),
    [selectedJobOrder],
  )
  const vesselLoa = useMemo(
    () => parseGt(selectedJobOrder?.vessel?.loa_meters) || 70,
    [selectedJobOrder],
  )
  const vesselGt = primaryGt + secondaryGt
  const [lastSyncedGt, setLastSyncedGt] = useState(0)

  // Sinkronisasi ulang baris rumus saat GR kapal selesai dimuat dari API
  if (vesselGt > 0 && vesselGt !== lastSyncedGt) {
    setLastSyncedGt(vesselGt)
    if (lines.some((ln) => ln.serviceItem && isFormulaItem(ln.serviceItem))) {
      setLines((prev) =>
        prev.map((ln) =>
          ln.serviceItem && isFormulaItem(ln.serviceItem)
            ? recomputeLine(ln, primaryGt, secondaryGt, vesselLoa)
            : ln,
        ),
      )
    }
  }

  // Hydrate baris dari invoice eksisting (menggabungkan group_header + sub_item kru + note)
  if (invoice && hydratedId !== invoice.id) {
    setManualInvoiceNo(invoice.invoice_number ?? '')
    setInvoiceDate(invoice.invoice_date ?? todayIso())
    setNotes(invoice.notes ?? '')

    const rawLines = invoice.lines ?? []
    const built: DraftLine[] = []
    const byId = new Map<string, DraftLine>()

    for (const ln of rawLines) {
      if (ln.line_kind === 'note' && ln.parent_line_id && byId.has(ln.parent_line_id)) {
        const parent = byId.get(ln.parent_line_id)!
        parent.rowNote = ln.description
        continue
      }
      if (ln.line_kind === 'sub_item' && ln.parent_line_id && byId.has(ln.parent_line_id)) {
        const parent = byId.get(ln.parent_line_id)!
        const amt = Math.abs(Number(ln.amount))
        parent.isCrewItem = true
        parent.crewSubRows.push({
          uid: ln.id || uid(),
          date: ln.service_date ?? parent.serviceDate,
          crewName: ln.crew_name ?? ln.description,
          amount: amt,
        })
        if (parent.unitPrice === 0 && amt > 0) {
          parent.unitPrice =
            parent.discountPct > 0
              ? Math.round((amt / (1 - parent.discountPct / 100)) * 100) / 100
              : amt
        }
        parent.qty = parent.crewSubRows.length
        parent.amount = Math.round(parent.crewSubRows.reduce((s, r) => s + r.amount, 0) * 100) / 100
        continue
      }

      const amtVal = Math.abs(Number(ln.amount))
      const qtyVal = ln.qty != null && Number(ln.qty) > 0 ? Number(ln.qty) : 1
      const unitVal = ln.unit_price != null ? Number(ln.unit_price) : amtVal
      const discVal = ln.discount_pct != null ? Number(ln.discount_pct) : 0

      const draft: DraftLine = {
        uid: ln.id || uid(),
        serviceItem: null,
        categoryId: ln.category_id,
        isCrewItem: ln.line_kind === 'group_header' || Boolean(ln.crew_name),
        serviceDate: ln.service_date ?? invoice.invoice_date ?? todayIso(),
        description: ln.description,
        rowNote: '',
        showNoteEditor: false,
        discountPct: Number.isFinite(discVal) ? discVal : 0,
        showDiscountEditor: false,
        showFormula: Boolean(ln.formula_text),
        crewSubRows: [],
        qty: qtyVal,
        unitPrice: Number.isFinite(unitVal) ? unitVal : 0,
        days: 10,
        dockDaysExcluded: 0,
        trips: 2,
        hours: 2.17,
        multiplierPct: 100,
        actualCost: 0,
        exchangeRate: 14000,
        rawAmount: amtVal,
        amount: amtVal,
        formulaText:
          ln.formula_text ?? `${qtyVal} × ${formatUsd(unitVal)} = ${formatUsd(amtVal)}`,
      }
      built.push(draft)
      if (ln.id) byId.set(ln.id, draft)
    }

    setLines(built)
    setHydratedId(invoice.id)
  }

  const filteredTariffs = useMemo(() => {
    const q = tariffSearch.trim().toLowerCase()
    return catalogItems.filter((item) => {
      const sec = item.quotation_section ?? 'I'
      if (tariffSection !== 'all' && sec !== tariffSection) return false
      if (q && !item.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [catalogItems, tariffSearch, tariffSection])

  const grandTotal = useMemo(
    () => Math.round(lines.reduce((sum, ln) => sum + ln.amount, 0) * 100) / 100,
    [lines],
  )

  // --- B. Bangun Payload Baris (termasuk sub-baris kru & catatan baris) ---
  const buildLinesPayload = () => {
    const out: Array<Record<string, unknown>> = []

    for (const ln of lines) {
      if (ln.crewSubRows.length > 0) {
        const parentIdx = out.length
        out.push({
          lineKind: 'group_header',
          serviceDate: ln.serviceDate || null,
          description: ln.description.trim() || 'Layanan Kru',
          discountPct: ln.discountPct > 0 ? ln.discountPct.toFixed(2) : null,
          formulaText: ln.formulaText || null,
          amount: '0.00',
        })
        for (const sub of ln.crewSubRows) {
          out.push({
            lineKind: 'sub_item',
            parentIndex: parentIdx,
            serviceDate: sub.date || ln.serviceDate || null,
            crewName: sub.crewName,
            description: sub.crewName,
            qty: '1.000',
            unitPrice: ln.unitPrice.toFixed(2),
            discountPct: ln.discountPct > 0 ? ln.discountPct.toFixed(2) : null,
            amount: Math.abs(sub.amount).toFixed(2),
            categoryId: ln.categoryId ?? null,
          })
        }
        if (ln.rowNote.trim() !== '') {
          out.push({
            lineKind: 'note',
            parentIndex: parentIdx,
            description: ln.rowNote.trim(),
            amount: '0.00',
          })
        }
      } else {
        const parentIdx = out.length
        out.push({
          lineKind: 'item',
          serviceDate: ln.serviceDate || null,
          description: ln.description.trim() || 'Layanan Keagenan',
          qty: ln.qty.toFixed(3),
          unitPrice: ln.unitPrice.toFixed(2),
          discountPct: ln.discountPct > 0 ? ln.discountPct.toFixed(2) : null,
          amount: Math.abs(ln.amount).toFixed(2),
          formulaText: ln.formulaText || null,
          categoryId: ln.categoryId ?? null,
        })
        if (ln.rowNote.trim() !== '') {
          out.push({
            lineKind: 'note',
            parentIndex: parentIdx,
            description: ln.rowNote.trim(),
            amount: '0.00',
          })
        }
      }
    }

    return out
  }

  // --- C. Mutasi Simpan (v1), Versi Baru (v2/v3...), Terbitkan & Lunas ---
  const saveCurrent = useMutation({
    mutationFn: async () => {
      if (!effectiveJobOrderId) throw new Error('Pilih kunjungan kapal terlebih dahulu.')
      if (lines.length === 0) throw new Error('Tambahkan minimal 1 baris layanan terlebih dahulu.')
      const payloadLines = buildLinesPayload()

      if (isExisting && invoice && invoice.status === 'draft') {
        const res = await api.put<{ data: Invoice }>(`/invoices/${invoice.id}`, {
          manualInvoiceNumber: manualInvoiceNo.trim() || null,
          invoiceDate: invoiceDate || null,
          notes: notes.trim() || null,
          lines: payloadLines,
        })
        return res.data.data
      }

      const res = await api.post<{ data: Invoice }>('/invoices', {
        jobOrderId: effectiveJobOrderId,
        type: 'pre_departure',
        manualInvoiceNumber: manualInvoiceNo.trim() || null,
        invoiceDate: invoiceDate || null,
        notes: notes.trim() || null,
        lines: payloadLines,
      })
      return res.data.data
    },
    onSuccess: (saved) => {
      toast.success(isExisting ? 'Perubahan tersimpan.' : 'Invoice v1 berhasil disimpan.')
      void qc.invalidateQueries({ queryKey: ['invoices'] })
      void qc.invalidateQueries({ queryKey: ['billing-summary'] })
      void qc.invalidateQueries({ queryKey: ['job-orders'] })
      if (!isExisting) {
        setHydratedId(null)
        navigate(`/invoices/${saved.id}`, { replace: true })
      }
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Gagal menyimpan invoice.')),
  })

  const saveNewVersion = useMutation({
    mutationFn: async () => {
      if (!invoice) throw new Error('Simpan v1 terlebih dahulu.')
      if (lines.length === 0) throw new Error('Tambahkan minimal 1 baris layanan terlebih dahulu.')
      const res = await api.post<{ data: Invoice }>(`/invoices/${invoice.id}/versions`, {
        manualInvoiceNumber: manualInvoiceNo.trim() || null,
        invoiceDate: invoiceDate || null,
        notes: notes.trim() || null,
        lines: buildLinesPayload(),
      })
      return res.data.data
    },
    onSuccess: (created) => {
      const nextV = (created.revision ?? 0) + 1
      toast.success(`Versi baru v${nextV} berhasil disimpan.`)
      void qc.invalidateQueries({ queryKey: ['invoices'] })
      void qc.invalidateQueries({ queryKey: ['billing-summary'] })
      setHydratedId(null)
      navigate(`/invoices/${created.id}`, { replace: true })
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Gagal menyimpan versi baru.')),
  })

  const issueInvoice = useMutation({
    mutationFn: async () => {
      if (!invoice) return null
      return (await api.post<{ data: Invoice }>(`/invoices/${invoice.id}/issue`)).data.data
    },
    onSuccess: () => {
      toast.success('Invoice berhasil diterbitkan.')
      void qc.invalidateQueries({ queryKey: ['invoices'] })
      void qc.invalidateQueries({ queryKey: ['billing-summary'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Gagal menerbitkan invoice.')),
  })

  const markPaid = useMutation({
    mutationFn: async () => {
      if (!invoice) return null
      return (await api.post<{ data: Invoice }>(`/invoices/${invoice.id}/mark-paid`, {})).data.data
    },
    onSuccess: () => {
      toast.success('Invoice ditandai lunas.')
      void qc.invalidateQueries({ queryKey: ['invoices'] })
      void qc.invalidateQueries({ queryKey: ['billing-summary'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Gagal menandai lunas.')),
  })

  const handleDownloadPdf = async () => {
    if (!invoice) return
    setPdfBusy(true)
    try {
      const ver = `v${(invoice.revision ?? 0) + 1}`
      await downloadFile(`/invoices/${invoice.id}/pdf`, `Invoice-${ver}.pdf`)
    } catch {
      toast.error('Gagal mengunduh PDF invoice.')
    } finally {
      setPdfBusy(false)
    }
  }

  // --- D. Handler Baris, Drag-and-Drop, & Pilih Kru Sub-baris ---
  const addTariffLine = (item: ServiceItem) => {
    const newLine = createLineFromServiceItem(item, primaryGt, secondaryGt, vesselLoa)
    setLines((prev) => [...prev, newLine])
    if (newLine.isCrewItem && vesselCrew.length > 0) {
      setOpenCrewRowUid(newLine.uid)
    }
  }

  const updateLine = (lineUid: string, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((ln) =>
        ln.uid === lineUid
          ? recomputeLine({ ...ln, ...patch }, primaryGt, secondaryGt, vesselLoa)
          : ln,
      ),
    )
  }

  const insertBlankAt = (index: number) => {
    setLines((prev) => {
      const next = [...prev]
      next.splice(index, 0, createBlankLine())
      return next
    })
  }

  const removeLine = (lineUid: string) => {
    setLines((prev) => prev.filter((ln) => ln.uid !== lineUid))
  }

  const moveLine = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || to >= lines.length) return
    setLines((prev) => {
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  const toggleCrewSubRow = (lineUid: string, crewName: string) => {
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.uid !== lineUid) return ln
        const exists = ln.crewSubRows.some((s) => s.crewName === crewName)
        const nextSubs = exists
          ? ln.crewSubRows.filter((s) => s.crewName !== crewName)
          : [
              ...ln.crewSubRows,
              {
                uid: uid(),
                date: ln.serviceDate || todayIso(),
                crewName,
                amount: applyRowDiscount(ln.unitPrice, ln.discountPct),
              },
            ]
        return recomputeLine(
          { ...ln, isCrewItem: true, crewSubRows: nextSubs },
          primaryGt,
          secondaryGt,
          vesselLoa,
        )
      }),
    )
  }

  const selectAllCrewSubRows = (lineUid: string) => {
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.uid !== lineUid) return ln
        const existingMap = new Map(ln.crewSubRows.map((s) => [s.crewName, s]))
        const nextSubs: CrewSubRow[] = vesselCrew.map(
          (c) =>
            existingMap.get(c.name) ?? {
              uid: uid(),
              date: ln.serviceDate || todayIso(),
              crewName: c.name,
              amount: applyRowDiscount(ln.unitPrice, ln.discountPct),
            },
        )
        return recomputeLine(
          { ...ln, isCrewItem: true, crewSubRows: nextSubs },
          primaryGt,
          secondaryGt,
          vesselLoa,
        )
      }),
    )
  }

  const updateCrewSubRowDate = (lineUid: string, subUid: string, nextDate: string) => {
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.uid !== lineUid) return ln
        return {
          ...ln,
          crewSubRows: ln.crewSubRows.map((s) => (s.uid === subUid ? { ...s, date: nextDate } : s)),
        }
      }),
    )
  }

  const updateCrewSubRowAmount = (lineUid: string, subUid: string, nextAmount: number) => {
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.uid !== lineUid) return ln
        const nextSubs = ln.crewSubRows.map((s) =>
          s.uid === subUid ? { ...s, amount: Math.max(0, nextAmount) } : s,
        )
        return recomputeLine({ ...ln, crewSubRows: nextSubs }, primaryGt, secondaryGt, vesselLoa)
      }),
    )
  }

  const removeCrewSubRow = (lineUid: string, subUid: string) => {
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.uid !== lineUid) return ln
        const nextSubs = ln.crewSubRows.filter((s) => s.uid !== subUid)
        return recomputeLine({ ...ln, crewSubRows: nextSubs }, primaryGt, secondaryGt, vesselLoa)
      }),
    )
  }

  // ============================================================================
  // 3. STEP 1: PILIH KUNJUNGAN KAPAL
  // ============================================================================

  if (!isExisting && !paramJobOrderId) {
    const calls = (callsPage?.data ?? []).filter((c) => c.status !== 'lost')
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <PageHeader
          breadcrumbs={[
            { label: 'Invoice', to: '/invoices' },
            { label: 'Buat Invoice Baru' },
          ]}
          backTo="/invoices"
          title="Pilih Kunjungan Kapal"
          subtitle="Pilih kedatangan / kunjungan kapal yang akan dibuatkan invoice (dimulai dari v1)."
        />

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="rounded-full pl-10"
            placeholder="Cari nama kapal, pemilik (Bill To), atau nomor JO..."
            value={callSearch}
            onChange={(e) => setCallSearch(e.target.value)}
          />
        </div>

        {callsLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-20 rounded-2xl" />
          </div>
        ) : calls.length === 0 ? (
          <Card className="rounded-2xl">
            <CardContent className="py-12 text-center space-y-3">
              <p className="text-sm text-muted-foreground">
                Belum ada kunjungan kapal. Daftarkan kunjungan kapal terlebih dahulu.
              </p>
              <Button asChild size="sm" className="rounded-full">
                <Link to="/job-orders/new">+ Buat Kunjungan Kapal</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3">
            {calls.map((call) => (
              <button
                key={call.id}
                type="button"
                onClick={() => setSearchParams({ jobOrderId: call.id }, { replace: true })}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4 text-left shadow-2xs transition-all hover:border-foreground hover:bg-muted/30"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                    <Ship className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-foreground">
                        {call.vessel_name}
                      </span>
                      {call.vessel?.flag && (
                        <Badge variant="outline" className="text-[10px]">
                          {call.vessel.flag}
                        </Badge>
                      )}
                      {call.vessel?.grt && (
                        <span className="font-mono text-xs text-muted-foreground">
                          {call.vessel.grt} GT
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      Bill To:{' '}
                      <span className="font-medium text-foreground">{call.owner_name ?? '—'}</span> ·{' '}
                      <span className="font-mono">{call.jo_number}</span>
                    </div>
                  </div>
                </div>
                <span className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground">
                  Buat Invoice →
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  // ============================================================================
  // 4. STEP 2: KANVAS INVOICE (KIRI) + PANEL DAFTAR TARIF STICKY (KANAN)
  // ============================================================================

  if (invLoading || (Boolean(effectiveJobOrderId) && joLoading && !invoice)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-[600px] rounded-2xl" />
      </div>
    )
  }

  if (invError) {
    return <QueryError onRetry={() => void refetchInv()} />
  }

  const currentVersionNum = (invoice?.revision ?? 0) + 1
  const versionsList =
    invoice?.revisions && invoice.revisions.length > 0
      ? invoice.revisions
      : [{ id: invoice?.id ?? 'new', revision: invoice?.revision ?? 0, status: invoice?.status ?? 'draft' }]
  const maxVersionNum = Math.max(...versionsList.map((v) => (v.revision ?? 0) + 1), currentVersionNum)
  const nextVersionLabel = `v${maxVersionNum + 1}`

  const isReadOnly = !canManage || (isExisting && invoice?.status !== 'draft')
  const vesselName = selectedJobOrder?.vessel_name ?? invoice?.job_order?.vessel_name ?? '—'
  const vesselFlag = selectedJobOrder?.vessel?.flag ?? invoice?.job_order?.vessel?.flag
  const joNumber = selectedJobOrder?.jo_number ?? invoice?.job_order?.jo_number ?? '—'
  const ownerName = selectedJobOrder?.owner_name ?? invoice?.job_order?.owner_name ?? '—'
  const ownerAddress = invoice?.job_order?.client?.billing_address ?? null
  const ownerContact = invoice?.job_order?.client?.contact_name ?? null

  const contextLine = rowContextMenu
    ? lines.find((l) => l.uid === rowContextMenu.lineUid) ?? null
    : null

  return (
    <div className="space-y-4 pb-16">
      {/* Toolbar Melayang di Atas: Kembali + Versi (v1, v2, v3) + Tombol Simpan / Terbitkan / PDF */}
      <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card/95 backdrop-blur px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-8 rounded-full px-2.5 text-xs gap-1"
          >
            <Link to={effectiveJobOrderId ? `/job-orders/${effectiveJobOrderId}` : '/invoices'}>
              <ArrowLeft className="size-3.5" />
              Kembali
            </Link>
          </Button>

          <div className="h-4 w-px bg-border" />

          <div className="flex items-center gap-1">
            {versionsList.map((ver) => {
              const vNum = (ver.revision ?? 0) + 1
              const isCurrent = ver.id === (invoice?.id ?? 'new')
              return (
                <button
                  key={ver.id}
                  type="button"
                  disabled={isCurrent || ver.id === 'new'}
                  onClick={() => {
                    setHydratedId(null)
                    navigate(`/invoices/${ver.id}`)
                  }}
                  className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold transition-colors ${
                    isCurrent
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'border border-border bg-background text-foreground hover:bg-accent'
                  }`}
                >
                  v{vNum}
                </button>
              )
            })}
          </div>

          {invoice && (
            <Badge
              variant={invoiceStatusVariant[invoice.status]}
              className="rounded-full text-[11px]"
            >
              {invoice.status}
            </Badge>
          )}

          {selectedJobOrder && (
            <div className="inline-flex items-center rounded-full border border-border bg-muted/40 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setViewMode('canvas')}
                className={`rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                  viewMode === 'canvas'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Kanvas Tree ({callInvoices.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                  viewMode === 'edit'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Fokus Edit Invoice
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {invoice && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full px-3 text-xs gap-1.5"
              disabled={pdfBusy}
              onClick={() => void handleDownloadPdf()}
            >
              <Download className="size-3.5" />
              {pdfBusy ? 'PDF…' : 'PDF'}
            </Button>
          )}

          {canManage && !isReadOnly && (
            <Button
              type="button"
              size="sm"
              className="h-8 rounded-full px-3.5 text-xs gap-1.5"
              disabled={saveCurrent.isPending || lines.length === 0}
              onClick={() => saveCurrent.mutate()}
            >
              <Save className="size-3.5" />
              {saveCurrent.isPending
                ? 'Menyimpan…'
                : isExisting
                  ? `Simpan v${currentVersionNum}`
                  : 'Simpan v1'}
            </Button>
          )}

          {canManage && isExisting && invoice && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 rounded-full px-3.5 text-xs gap-1.5"
              disabled={saveNewVersion.isPending || lines.length === 0}
              onClick={() => saveNewVersion.mutate()}
            >
              <GitBranch className="size-3.5" />
              {saveNewVersion.isPending ? 'Menyimpan…' : `Simpan ${nextVersionLabel}`}
            </Button>
          )}

          {canIssue && invoice?.status === 'draft' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full px-3 text-xs gap-1.5"
              disabled={issueInvoice.isPending}
              onClick={() => issueInvoice.mutate()}
            >
              <Send className="size-3.5" />
              Terbitkan
            </Button>
          )}

          {canIssue && invoice?.status === 'sent' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full px-3 text-xs gap-1.5"
              disabled={markPaid.isPending}
              onClick={() => markPaid.mutate()}
            >
              <CheckCircle2 className="size-3.5" />
              Lunas
            </Button>
          )}
        </div>
      </div>

      {/* MODE 1: KANVAS TREE BERDASARKAN KAPAL (Pemilik -> Kapal -> Kedatangan -> Invoice) */}
      {selectedJobOrder && viewMode === 'canvas' && (
        <InvoiceTreeCanvas
          initialVesselId={selectedJobOrder.vessel?.id}
          activeInvoiceId={invoice?.id}
          onFocusEdit={(invId) => {
            setViewMode('edit')
            navigate(`/invoices/${invId}/edit`)
          }}
          onCreateInvoice={(joId) => {
            setViewMode('edit')
            navigate(`/invoices/new?jobOrderId=${joId}`)
          }}
        />
      )}

      {/* MODE 2: FOKUS EDIT 1 INVOICE (Kanvas Lembar Invoice + Katalog Daftar Tarif Sticky) */}
      {viewMode === 'edit' && (
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* KIRI: Latar Kanvas Titik-Titik + Lembar Kertas Invoice PT. AST */}
        <div className="flex-1 min-w-0 rounded-3xl border border-border/70 bg-[radial-gradient(#d4d4d8_1px,transparent_1px)] [background-size:16px_16px] dark:bg-[radial-gradient(#27272a_1px,transparent_1px)] p-3 sm:p-6">
          <article className="mx-auto max-w-4xl rounded-2xl border border-border bg-card shadow-lg overflow-hidden">
            {/* Kop Resmi PT. AST */}
            <header className="border-b-2 border-foreground/80 px-5 sm:px-8 py-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <img
                  src="/images/ast-logo.png"
                  alt="PT. AST"
                  className="h-11 w-11 shrink-0 rounded-xl border border-border bg-background p-1 object-contain"
                />
                <div>
                  <h1 className="text-base font-extrabold tracking-tight text-foreground">
                    PT. AWAK SAMUDERA TRANSPORTASI
                  </h1>
                  <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                    Jl. Brigjend Katamso, RT. 001/XV, Tanjung Uncang, Batu Aji, Batam
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Tel. +62 (778) 6007249/50 · Email: platforms@awak.co.id
                  </p>
                </div>
              </div>

              <div className="sm:text-right">
                <div className="inline-flex items-center gap-2">
                  <span className="text-xl font-black tracking-widest uppercase text-foreground">
                    INVOICE
                  </span>
                  <Badge variant="default" className="font-mono text-xs">
                    v{currentVersionNum}
                  </Badge>
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  Klik kanan baris untuk rumus, catatan, diskon, atau tambah baris
                </div>
              </div>
            </header>

            {/* Blok Bill To (Kiri) + Invoice No / Date / Subject (Kanan) sesuai Excel AST */}
            <section className="grid gap-5 border-b border-border/80 bg-muted/20 px-5 sm:px-8 py-4 sm:grid-cols-12">
              <div className="sm:col-span-6 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  To (Bill To) :
                </div>
                <div className="text-sm font-bold text-foreground">{ownerName}</div>
                {ownerAddress && (
                  <p className="text-xs text-muted-foreground whitespace-pre-line leading-relaxed">
                    {ownerAddress}
                  </p>
                )}
                {ownerContact && (
                  <p className="text-xs text-muted-foreground">Attn : {ownerContact}</p>
                )}
              </div>

              <div className="sm:col-span-6 sm:border-l sm:border-border/70 sm:pl-5 space-y-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-muted-foreground font-medium">
                    Invoice No.
                  </span>
                  <span className="text-muted-foreground">:</span>
                  <Input
                    disabled={isReadOnly}
                    placeholder="0354/AST.INV/V/2026 (opsional)"
                    className="h-7 flex-1 font-mono text-xs bg-background"
                    value={manualInvoiceNo}
                    onChange={(e) => setManualInvoiceNo(e.target.value)}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-muted-foreground font-medium">Date</span>
                  <span className="text-muted-foreground">:</span>
                  <Input
                    type="date"
                    disabled={isReadOnly}
                    className="h-7 flex-1 font-mono text-xs bg-background"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                  />
                </div>
                <div className="flex items-baseline gap-2 pt-0.5">
                  <span className="w-20 shrink-0 text-muted-foreground font-medium">Subject</span>
                  <span className="text-muted-foreground">:</span>
                  <div className="font-semibold text-foreground">
                    {vesselName}
                    {vesselFlag ? ` (${vesselFlag})` : ''}{' '}
                    {vesselGt > 0 && (
                      <span className="font-mono text-[11px] font-normal text-muted-foreground">
                        · {vesselGt.toLocaleString('de-DE')} GT
                      </span>
                    )}
                    <div className="font-mono text-[10px] font-normal text-muted-foreground">
                      JO: {joNumber} · Kru terdaftar: {vesselCrew.length} orang
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Header Kolom Resmi PT. AST: No | Date | Description | Amount (USD) */}
            <div className="hidden sm:grid sm:grid-cols-12 gap-2 border-b border-border bg-muted/40 px-4 sm:px-6 py-2.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <div className="col-span-1">No</div>
              <div className="col-span-2">Date</div>
              <div className="col-span-6">Description</div>
              <div className="col-span-3 text-right">Amount (USD)</div>
            </div>

            {/* Baris-Baris Invoice (Drag & Drop + Klik Kanan Context Menu) */}
            <div className="divide-y divide-border/60">
              {lines.length === 0 ? (
                <div className="py-16 px-6 text-center space-y-2">
                  <Anchor className="mx-auto size-8 text-muted-foreground/40" />
                  <p className="text-sm font-medium text-foreground">Lembar Invoice masih kosong</p>
                  <p className="text-xs text-muted-foreground">
                    Klik layanan di panel <strong>Daftar Tarif</strong> di sebelah kanan untuk menambahkan baris ke invoice.
                  </p>
                </div>
              ) : (
                lines.map((line, index) => {
                  const item = line.serviceItem
                  const isFormula = item ? isFormulaItem(item) : false
                  const isCostPlus = item?.pricing_type === 'cost_plus_percent'
                  const hasCrewSubs = line.crewSubRows.length > 0
                  const showCrewDrawer = openCrewRowUid === line.uid
                  const isDropTarget = dragOverIndex === index && dragIndex !== index

                  return (
                    <div
                      key={line.uid}
                      draggable={!isReadOnly}
                      onDragStart={() => setDragIndex(index)}
                      onDragOver={(e) => {
                        e.preventDefault()
                        if (dragOverIndex !== index) setDragOverIndex(index)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (dragIndex !== null) moveLine(dragIndex, index)
                        setDragIndex(null)
                        setDragOverIndex(null)
                      }}
                      onDragEnd={() => {
                        setDragIndex(null)
                        setDragOverIndex(null)
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        setRowContextMenu({
                          x: Math.min(e.clientX, window.innerWidth - 230),
                          y: Math.min(e.clientY, window.innerHeight - 280),
                          lineUid: line.uid,
                          index,
                        })
                      }}
                      className={`px-4 sm:px-6 py-3 transition-colors hover:bg-muted/25 ${
                        isDropTarget ? 'border-t-2 border-t-primary bg-accent/40' : ''
                      }`}
                    >
                      {/* Baris Utama */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-start">
                        {/* Kolom 1: Drag Handle + Nomor */}
                        <div className="sm:col-span-1 flex items-center gap-1 pt-1 select-none">
                          {!isReadOnly && (
                            <GripVertical
                              className="size-3.5 text-muted-foreground/60 cursor-grab active:cursor-grabbing shrink-0"
                              aria-label="Geser urutan baris"
                            />
                          )}
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {index + 1}
                          </span>
                        </div>

                        {/* Kolom 2: Date per baris (disembunyikan untuk item per-kru seperti Shorepass; tanggal ada di tiap kru) */}
                        <div className="sm:col-span-2">
                          {!line.isCrewItem && (
                            <input
                              type="date"
                              disabled={isReadOnly}
                              className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 font-mono text-[11px] text-foreground hover:border-border focus:border-border focus:bg-background outline-none"
                              value={line.serviceDate}
                              onChange={(e) =>
                                updateLine(line.uid, { serviceDate: e.target.value })
                              }
                            />
                          )}
                        </div>

                        {/* Kolom 3: Description + Inline Controls + Note + Discount Label + Formula */}
                        <div className="sm:col-span-6 min-w-0 space-y-1.5">
                          <input
                            disabled={isReadOnly}
                            className="w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm font-medium text-foreground hover:border-border focus:border-border focus:bg-background outline-none"
                            value={line.description}
                            onChange={(e) =>
                              updateLine(line.uid, { description: e.target.value })
                            }
                          />

                          {/* Kontrol Ringkas Qty / Harga / Parameter Rumus */}
                          {!isReadOnly && (
                            <div className="flex flex-wrap items-center gap-1.5 pl-1">
                              {isCostPlus ? (
                                <div className="inline-flex items-center gap-1 text-[11px]">
                                  <span className="text-muted-foreground">Tagihan USD:</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    className="w-24 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-right"
                                    value={line.actualCost}
                                    onChange={(e) =>
                                      updateLine(line.uid, {
                                        actualCost: Number(e.target.value) || 0,
                                      })
                                    }
                                  />
                                </div>
                              ) : item?.pricing_type === 'gt_block_rate' ? (
                                <div className="inline-flex items-center gap-1 text-[11px]">
                                  <span className="text-muted-foreground">Hari:</span>
                                  <input
                                    type="number"
                                    min={1}
                                    className="w-14 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-center"
                                    value={line.days}
                                    onChange={(e) =>
                                      updateLine(line.uid, { days: Number(e.target.value) || 1 })
                                    }
                                  />
                                </div>
                              ) : item?.pricing_type === 'fixed_plus_gt_min' ? (
                                <div className="inline-flex items-center gap-1 text-[11px]">
                                  <span className="text-muted-foreground">Trip:</span>
                                  <input
                                    type="number"
                                    min={1}
                                    className="w-14 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-center"
                                    value={line.trips}
                                    onChange={(e) =>
                                      updateLine(line.uid, { trips: Number(e.target.value) || 1 })
                                    }
                                  />
                                </div>
                              ) : item?.pricing_type === 'tiered_gt_hourly' ? (
                                <div className="inline-flex items-center gap-1 text-[11px]">
                                  <span className="text-muted-foreground">Jam:</span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min={0.5}
                                    className="w-16 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-center"
                                    value={line.hours}
                                    onChange={(e) =>
                                      updateLine(line.uid, {
                                        hours: Number(e.target.value) || 2.17,
                                      })
                                    }
                                  />
                                  <span className="text-muted-foreground">Kurs:</span>
                                  <input
                                    type="number"
                                    min={1}
                                    className="w-20 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-right"
                                    value={line.exchangeRate}
                                    onChange={(e) =>
                                      updateLine(line.uid, {
                                        exchangeRate: Number(e.target.value) || 16000,
                                      })
                                    }
                                  />
                                </div>
                              ) : item?.pricing_type === 'custom_formula' ? (
                                <div className="inline-flex items-center gap-1 text-[11px]">
                                  <span className="text-muted-foreground">Hari/Qty:</span>
                                  <input
                                    type="number"
                                    min={1}
                                    className="w-16 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-center"
                                    value={line.days}
                                    onChange={(e) =>
                                      updateLine(line.uid, {
                                        days: Number(e.target.value) || 1,
                                        qty: Number(e.target.value) || 1,
                                      })
                                    }
                                  />
                                </div>
                              ) : !hasCrewSubs ? (
                                <div className="inline-flex items-center gap-1.5 text-[11px]">
                                  <div className="inline-flex items-center rounded-full border border-border bg-background px-1">
                                    <button
                                      type="button"
                                      disabled={line.qty <= 1}
                                      className="p-0.5 hover:text-foreground disabled:opacity-40"
                                      onClick={() =>
                                        updateLine(line.uid, { qty: Math.max(1, line.qty - 1) })
                                      }
                                    >
                                      <Minus className="size-2.5" />
                                    </button>
                                    <input
                                      type="number"
                                      min={1}
                                      className="w-8 bg-transparent text-center font-mono text-[11px] font-semibold outline-none"
                                      value={line.qty}
                                      onChange={(e) =>
                                        updateLine(line.uid, { qty: Number(e.target.value) || 1 })
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="p-0.5 hover:text-foreground"
                                      onClick={() => updateLine(line.uid, { qty: line.qty + 1 })}
                                    >
                                      <Plus className="size-2.5" />
                                    </button>
                                  </div>
                                  {!isFormula && (
                                    <>
                                      <span className="text-muted-foreground">× USD</span>
                                      <input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        className="w-20 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-right"
                                        value={line.unitPrice}
                                        onChange={(e) =>
                                          updateLine(line.uid, {
                                            unitPrice: Number(e.target.value) || 0,
                                          })
                                        }
                                      />
                                    </>
                                  )}
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1 text-[11px]">
                                  <span className="text-muted-foreground">Tarif/kru USD:</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    className="w-20 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-right"
                                    value={line.unitPrice}
                                    onChange={(e) =>
                                      updateLine(line.uid, {
                                        unitPrice: Number(e.target.value) || 0,
                                      })
                                    }
                                  />
                                </div>
                              )}

                              {/* Tombol cepat Pilih Kru untuk layanan kru */}
                              {line.isCrewItem && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenCrewRowUid(showCrewDrawer ? null : line.uid)
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-foreground hover:text-foreground"
                                >
                                  <Users className="size-2.5" />
                                  Pilih Kru ({line.crewSubRows.length}/{vesselCrew.length})
                                </button>
                              )}
                            </div>
                          )}

                          {/* Label Diskon per Baris (after disc. 5%) */}
                          {line.discountPct > 0 && !line.showDiscountEditor && (
                            <div className="pl-1 text-xs italic text-amber-700 dark:text-amber-400">
                              after disc. {line.discountPct}%
                            </div>
                          )}

                          {/* Editor Diskon per Baris (muncul lewat klik kanan -> Atur Diskon) */}
                          {line.showDiscountEditor && !isReadOnly && (
                            <div className="pl-1 flex items-center gap-1.5 text-xs">
                              <span className="text-muted-foreground">Diskon baris (%):</span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.5"
                                className="w-16 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-xs text-right"
                                value={line.discountPct}
                                onChange={(e) =>
                                  updateLine(line.uid, {
                                    discountPct: Number(e.target.value) || 0,
                                  })
                                }
                              />
                              <button
                                type="button"
                                className="text-[11px] text-muted-foreground hover:text-foreground underline"
                                onClick={() =>
                                  updateLine(line.uid, { showDiscountEditor: false })
                                }
                              >
                                Selesai
                              </button>
                            </div>
                          )}

                          {/* Catatan per Baris (seperti Excel: vessel stays in dock...) */}
                          {line.showNoteEditor && !isReadOnly ? (
                            <div className="pl-1 flex items-center gap-1.5">
                              <Input
                                className="h-7 text-xs italic bg-background"
                                placeholder="Tulis catatan untuk baris ini..."
                                value={line.rowNote}
                                onChange={(e) =>
                                  updateLine(line.uid, { rowNote: e.target.value })
                                }
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-7 rounded-full shrink-0"
                                onClick={() => updateLine(line.uid, { showNoteEditor: false })}
                              >
                                <Check className="size-3.5" />
                              </Button>
                            </div>
                          ) : (
                            line.rowNote && (
                              <div className="pl-1 text-xs italic text-muted-foreground leading-snug">
                                ({line.rowNote})
                              </div>
                            )
                          )}

                          {/* Rumus Perhitungan (HANYA muncul saat diaktifkan lewat Klik Kanan -> Tunjukkan Rumus) */}
                          {line.showFormula && line.formulaText && (
                            <div className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/60 px-2.5 py-1 font-mono text-[11px] text-foreground/85">
                              <Calculator className="size-3 shrink-0 text-muted-foreground" />
                              <span>{line.formulaText}</span>
                            </div>
                          )}
                        </div>

                        {/* Kolom 4: Amount (USD) — tampilkan total menu di header meskipun memiliki sub-baris kru */}
                        <div className="sm:col-span-3 flex items-start justify-end pt-0.5">
                          <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                            {formatUsd(line.amount)}
                          </span>
                        </div>
                      </div>

                      {/* Sub-baris per Kru ke bawah (format persis Excel AST: Tanggal | Nama Kru | USD) */}
                      {hasCrewSubs && (
                        <div className="mt-2 space-y-1 border-t border-dashed border-border/60 pt-2">
                          {line.crewSubRows.map((sub) => (
                            <div
                              key={sub.uid}
                              className="grid grid-cols-1 gap-1 sm:grid-cols-12 sm:items-center text-xs"
                            >
                              <div className="hidden sm:block sm:col-span-1" />
                              <div className="sm:col-span-2">
                                <input
                                  type="date"
                                  disabled={isReadOnly}
                                  className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-[11px] text-muted-foreground hover:border-border focus:border-border focus:bg-background outline-none"
                                  value={sub.date}
                                  onChange={(e) =>
                                    updateCrewSubRowDate(line.uid, sub.uid, e.target.value)
                                  }
                                />
                              </div>
                              <div className="sm:col-span-6 pl-2 font-medium text-foreground">
                                {sub.crewName}
                              </div>
                              <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                                {isReadOnly ? (
                                  <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                                    {formatUsd(sub.amount)}
                                  </span>
                                ) : (
                                  <div className="inline-flex items-center gap-0.5 rounded border border-transparent hover:border-border focus-within:border-border focus-within:bg-background px-1">
                                    <span className="font-mono text-[11px] text-muted-foreground">$</span>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min={0}
                                      className="w-16 bg-transparent py-0.5 text-right font-mono text-xs font-semibold tabular-nums text-foreground outline-none"
                                      value={sub.amount}
                                      onChange={(e) =>
                                        updateCrewSubRowAmount(
                                          line.uid,
                                          sub.uid,
                                          Number(e.target.value) || 0,
                                        )
                                      }
                                    />
                                  </div>
                                )}
                                {!isReadOnly && (
                                  <button
                                    type="button"
                                    className="text-muted-foreground hover:text-destructive"
                                    onClick={() => removeCrewSubRow(line.uid, sub.uid)}
                                    aria-label={`Hapus ${sub.crewName}`}
                                  >
                                    <X className="size-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                          <div className="grid grid-cols-12 pt-1 text-[11px] text-muted-foreground">
                            <div className="col-span-9 text-right pr-2">
                              Subtotal ({line.crewSubRows.length} kru):
                            </div>
                            <div className="col-span-3 text-right font-mono font-bold text-foreground">
                              {formatUsd(line.amount)}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Panel Pilih Kru dari Daftar Kru Kapal */}
                      {showCrewDrawer && !isReadOnly && (
                        <div className="mt-2.5 sm:ml-8 rounded-xl border border-border bg-muted/40 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              Pilih Kru Kapal {vesselName} (setiap kru jadi 1 baris di bawah)
                            </span>
                            <div className="flex items-center gap-1.5">
                              {vesselCrew.length > 0 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-6 rounded-full px-2.5 text-[11px]"
                                  onClick={() => selectAllCrewSubRows(line.uid)}
                                >
                                  Pilih Semua ({vesselCrew.length})
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 rounded-full px-2 text-[11px]"
                                onClick={() => setOpenCrewRowUid(null)}
                              >
                                Tutup
                              </Button>
                            </div>
                          </div>

                          {vesselCrew.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {vesselCrew.map((crew) => {
                                const checked = line.crewSubRows.some(
                                  (s) => s.crewName === crew.name,
                                )
                                return (
                                  <button
                                    key={crew.id}
                                    type="button"
                                    onClick={() => toggleCrewSubRow(line.uid, crew.name)}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                                      checked
                                        ? 'border-foreground bg-primary text-primary-foreground font-medium'
                                        : 'border-border bg-background text-foreground hover:bg-accent'
                                    }`}
                                  >
                                    {checked && <Check className="size-3" />}
                                    <span>{crew.name}</span>
                                    <span className="text-[10px] opacity-75">
                                      ({crew.role_type.replace('_', '-')})
                                    </span>
                                  </button>
                                )
                              })}
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Belum ada kru terdaftar di kunjungan kapal ini. Tambahkan di{' '}
                              <Link
                                to={`/job-orders/${effectiveJobOrderId}?tab=crew`}
                                className="underline font-medium text-foreground"
                              >
                                Daftar Kru Kapal
                              </Link>
                              .
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>

            {/* Footer GRAND TOTAL */}
            <footer className="border-t-2 border-foreground/80 bg-muted/25 px-5 sm:px-8 py-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="w-full sm:max-w-sm space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Catatan Invoice
                  </span>
                  <input
                    disabled={isReadOnly}
                    placeholder="Tambahkan catatan pembayaran / termin..."
                    className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs text-foreground hover:border-border focus:border-border focus:bg-background outline-none"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <div className="flex items-baseline gap-6 sm:justify-end">
                  <span className="text-sm font-extrabold uppercase tracking-wide text-foreground">
                    GRAND TOTAL
                  </span>
                  <span className="font-mono text-lg font-black tabular-nums text-foreground">
                    {formatUsd(grandTotal)}
                  </span>
                </div>
              </div>
            </footer>
          </article>
        </div>

        {/* KANAN: Panel Katalog Daftar Tarif Sticky (tetap di samping, tidak perlu scroll ke bawah) */}
        {!isReadOnly && (
          <aside className="w-full lg:w-80 xl:w-96 shrink-0 lg:sticky lg:top-16 rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
            <div className="border-b border-border/70 bg-muted/40 px-4 py-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Tambah dari Daftar Tarif
                </h2>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 rounded-full px-2.5 text-[11px] gap-1"
                  onClick={() => setLines((prev) => [...prev, createBlankLine()])}
                >
                  <Plus className="size-3" />
                  Baris Kosong
                </Button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
                <Input
                  className="h-8 rounded-full pl-8 text-xs bg-background"
                  placeholder="Cari layanan..."
                  value={tariffSearch}
                  onChange={(e) => setTariffSearch(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(['all', 'I', 'II', 'III'] as const).map((sec) => (
                  <Button
                    key={sec}
                    type="button"
                    size="sm"
                    variant={tariffSection === sec ? 'default' : 'outline'}
                    className="h-6 rounded-full px-2.5 text-[11px]"
                    onClick={() => setTariffSection(sec)}
                  >
                    {sec === 'all' ? 'Semua' : `Bagian ${sec}`}
                  </Button>
                ))}
              </div>
            </div>

            <div className="max-h-[62vh] overflow-y-auto divide-y divide-border/50">
              {filteredTariffs.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  Tidak ada layanan yang cocok.
                </div>
              ) : (
                filteredTariffs.map((item) => {
                  const usdRow = getGeneralUsdPrice(item)
                  const sec = item.quotation_section ?? 'I'
                  const formulaItem = isFormulaItem(item)
                  const previewLine =
                    formulaItem && vesselGt > 0
                      ? createLineFromServiceItem(item, primaryGt, secondaryGt, vesselLoa)
                      : null
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => addTariffLine(item)}
                      className="w-full flex items-start justify-between gap-2.5 px-3.5 py-2.5 text-left hover:bg-muted/50 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="font-mono text-[10px] py-0 shrink-0">
                            {sec}
                          </Badge>
                          <span className="text-xs font-medium text-foreground leading-snug">
                            {item.name}
                          </span>
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-0.5 truncate">
                          {SECTION_TITLES[sec]}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="block font-mono text-[11px] font-semibold tabular-nums text-foreground">
                          {formulaItem
                            ? previewLine
                              ? formatUsd(previewLine.amount)
                              : 'Rumus GR'
                            : usdRow?.unit_price != null
                              ? formatUsd(Number(usdRow.unit_price))
                              : item.pricing_type === 'cost_plus_percent'
                                ? `+${item.default_fee_pct ?? 15}%`
                                : 'By Request'}
                        </span>
                        {formulaItem && vesselGt > 0 && (
                          <span className="block font-mono text-[9px] text-muted-foreground">
                            Rumus GR
                          </span>
                        )}
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </aside>
        )}
      </div>
      )}

      {/* Menu Klik Kanan (Context Menu) pada Baris Invoice */}
      {rowContextMenu && contextLine && (
        <div
          style={{ left: rowContextMenu.x, top: rowContextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-56 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
            onClick={() => {
              updateLine(contextLine.uid, { showFormula: !contextLine.showFormula })
              setRowContextMenu(null)
            }}
          >
            <Calculator className="size-3.5 shrink-0" />
            <span>{contextLine.showFormula ? 'Sembunyikan Rumus' : 'Tunjukkan Rumus'}</span>
          </button>

          {!isReadOnly && (
            <>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                onClick={() => {
                  updateLine(contextLine.uid, { showNoteEditor: true })
                  setRowContextMenu(null)
                }}
              >
                <MessageSquareText className="size-3.5 shrink-0" />
                <span>{contextLine.rowNote ? 'Ubah Catatan Baris' : 'Tambah Catatan Baris'}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                onClick={() => {
                  updateLine(contextLine.uid, { showDiscountEditor: true })
                  setRowContextMenu(null)
                }}
              >
                <Percent className="size-3.5 shrink-0" />
                <span>Atur Diskon Baris (%)</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                onClick={() => {
                  setOpenCrewRowUid(contextLine.uid)
                  setRowContextMenu(null)
                }}
              >
                <Users className="size-3.5 shrink-0" />
                <span>Pilih Kru Kapal ({vesselCrew.length})</span>
              </button>

              <div className="my-1 h-px bg-border" />

              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                onClick={() => {
                  insertBlankAt(rowContextMenu.index)
                  setRowContextMenu(null)
                }}
              >
                <ArrowUp className="size-3.5 shrink-0" />
                <span>Tambah 1 Baris di Atas</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                onClick={() => {
                  insertBlankAt(rowContextMenu.index + 1)
                  setRowContextMenu(null)
                }}
              >
                <ArrowDown className="size-3.5 shrink-0" />
                <span>Tambah 1 Baris di Bawah</span>
              </button>

              <div className="my-1 h-px bg-border" />

              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-destructive hover:bg-destructive/10"
                onClick={() => {
                  removeLine(contextLine.uid)
                  setRowContextMenu(null)
                }}
              >
                <Trash2 className="size-3.5 shrink-0" />
                <span>Hapus Baris</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
