/**
 * ============================================================================
 * @file TariffCanvasView.tsx
 * @description Kanvas interaktif (`@xyflow/react`) untuk Daftar Tarif PT. AST
 *              sesuai patokan General Quotation PDF (patokan USD saja):
 *              - Simpul akar General Quotation terhubung ke Bagian I, II, III
 *                serta tabel 8-Tier Escort Tug BP Batam.
 *              - Sub-item dan rumus tampil langsung di bawah baris induknya.
 *              - Saat item diklik, panel di samping kanvas menampilkan rincian
 *                perhitungan langkah demi langkah ("berapa × berapa = hasil"),
 *                simulasi interaktif, dan form edit harga USD / parameter rumus
 *                langsung di tempat (tanpa modal tabel, tanpa Diskon, tanpa
 *                Valid From, tanpa Kode/Satuan).
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react'
import { toast } from 'sonner'
import {
  Anchor,
  Calculator,
  Download,
  Percent,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { useIsMobile } from '@/hooks/use-mobile'
import type { FormulaConfig, QuotationSection, ServiceItem } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  CUSTOM_FORMULA_VARIABLES,
  QUOTATION_SECTIONS,
  SECTION_TITLES,
  buildPdfSectionGroups,
  buildStepByStepCalculation,
  getEffectiveEscortTiers,
  getEffectiveVtsTiers,
  getFormulaLines,
  getGeneralUsdPrice,
  getPricingMethodLabel,
  getPrimaryRateLabel,
  hasMultiplier,
  isFormulaItem,
  readMultiplierPct,
  type EscortTierRow,
  type TariffGroupRow,
  type TariffSubEntry,
  type VtsTierRow,
} from './tariffStructure'

// ============================================================================
// 1. KONSTANTA POSISI & TIPE DATA SIMPUL (NODE POSITIONS & TYPES)
// ============================================================================

const INITIAL_POSITIONS: Record<string, { x: number; y: number }> = {
  root: { x: 520, y: 16 },
  'sec-I': { x: 16, y: 200 },
  'sec-II': { x: 510, y: 200 },
  'sec-III': { x: 1004, y: 200 },
  'escort-tiers': { x: 16, y: 760 },
}

export interface TariffCanvasViewProps {
  items: ServiceItem[]
  canManage: boolean
  canSeeFee: boolean
  onAddItem: (section: QuotationSection) => void
  onDeleteItem: (item: ServiceItem) => void
  onDownloadQuotation: () => void
  quotationBusy: boolean
}

type RootNodeData = {
  totalItems: number
  counts: Record<QuotationSection, number>
  quotationBusy: boolean
  onDownloadQuotation: () => void
}

type SectionNodeData = {
  section: QuotationSection
  groups: TariffGroupRow[]
  itemCount: number
  selectedItemId: string | null
  canManage: boolean
  savingItemId: string | null
  onSelectItem: (item: ServiceItem) => void
  onAddItem: (section: QuotationSection) => void
  onQuickMultiplier: (item: ServiceItem, nextPct: string) => void
}

type EscortNodeData = {
  escortItem: ServiceItem | null
  selectedItemId: string | null
  onSelectEscort: () => void
}

type TariffNode =
  | Node<RootNodeData, 'rootNode'>
  | Node<SectionNodeData, 'sectionNode'>
  | Node<EscortNodeData, 'escortTableNode'>

// ============================================================================
// 2. SUB-KOMPONEN RENDER BARIS ITEM & SUB-ITEM (ROW RENDERERS)
// ============================================================================

function CanvasLeafItem({
  item,
  prefix,
  label,
  subtitle,
  rateOverride,
  note,
  selected,
  canManage,
  savingItemId,
  onSelect,
  onQuickMultiplier,
  compact = false,
}: {
  item: ServiceItem
  prefix?: string
  label: string
  subtitle?: string
  rateOverride?: string
  note?: string
  selected: boolean
  canManage: boolean
  savingItemId: string | null
  onSelect: (item: ServiceItem) => void
  onQuickMultiplier: (item: ServiceItem, nextPct: string) => void
  compact?: boolean
}) {
  const rateText = getPrimaryRateLabel(item, rateOverride)
  const formulaLines = getFormulaLines(item)
  const showMultPill = hasMultiplier(item)
  const mult = readMultiplierPct(item.formula_config)

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect(item)
        }
      }}
      className={`rounded-lg border transition-colors cursor-pointer ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
      } ${
        selected
          ? 'border-foreground bg-accent/80 ring-1 ring-foreground/20'
          : 'border-transparent hover:border-border hover:bg-muted/40'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 flex items-baseline gap-1.5">
          {prefix && (
            <span className="text-[11px] font-semibold text-muted-foreground shrink-0">
              {prefix}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium leading-snug text-foreground break-words">
              {label}
            </div>
            {subtitle && (
              <div className="text-[11px] italic text-muted-foreground leading-snug mt-0.5">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showMultPill && (
            <button
              type="button"
              disabled={!canManage || savingItemId === item.id}
              onClick={(e) => {
                e.stopPropagation()
                const nextPct = mult === '100' ? '50' : '100'
                onQuickMultiplier(item, nextPct)
              }}
              title={canManage ? 'Toggle 100% / 50%' : `${mult}%`}
              className="inline-flex items-center gap-0.5 rounded-full border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold hover:bg-accent disabled:opacity-60"
            >
              <Percent className="size-2.5" />
              {mult}%
            </button>
          )}
          <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums whitespace-nowrap">
            {rateText}
          </span>
        </div>
      </div>

      {/* Rumus perhitungan langsung di bawah baris */}
      {formulaLines.length > 0 && (
        <div className="mt-1.5 ml-4 rounded-md bg-muted/60 px-2 py-1 space-y-0.5 border border-border/50">
          {formulaLines.map((line, idx) => (
            <div
              key={idx}
              className="font-mono text-[10px] text-foreground/85 leading-snug break-words"
            >
              {line}
            </div>
          ))}
        </div>
      )}

      {note && (
        <div className="mt-1 ml-4 text-[10px] italic text-muted-foreground leading-snug">
          {note}
        </div>
      )}
    </div>
  )
}

function CanvasSubEntryList({
  entries,
  selectedItemId,
  canManage,
  savingItemId,
  onSelectItem,
  onQuickMultiplier,
}: {
  entries: TariffSubEntry[]
  selectedItemId: string | null
  canManage: boolean
  savingItemId: string | null
  onSelectItem: (item: ServiceItem) => void
  onQuickMultiplier: (item: ServiceItem, nextPct: string) => void
}) {
  return (
    <div className="mt-1 ml-3.5 space-y-0.5 border-l border-border/80 pl-2">
      {entries.map((sub) => {
        if (sub.children && sub.children.length > 0) {
          return (
            <div key={sub.key} className="py-1">
              <div className="flex items-baseline gap-1.5 px-2 text-xs font-medium text-foreground">
                {sub.prefix && (
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {sub.prefix}
                  </span>
                )}
                <span>{sub.label}</span>
              </div>
              <CanvasSubEntryList
                entries={sub.children}
                selectedItemId={selectedItemId}
                canManage={canManage}
                savingItemId={savingItemId}
                onSelectItem={onSelectItem}
                onQuickMultiplier={onQuickMultiplier}
              />
            </div>
          )
        }
        if (!sub.item) return null
        return (
          <CanvasLeafItem
            key={sub.key}
            item={sub.item}
            prefix={sub.prefix}
            label={sub.label}
            rateOverride={sub.rateLabelOverride}
            note={sub.note}
            selected={sub.item.id === selectedItemId}
            canManage={canManage}
            savingItemId={savingItemId}
            onSelect={onSelectItem}
            onQuickMultiplier={onQuickMultiplier}
            compact
          />
        )
      })}
    </div>
  )
}

// ============================================================================
// 3. KOMPONEN SIMPUL REACT FLOW KUSTOM (CUSTOM CANVAS NODES)
// ============================================================================

function RootQuotationNode({ data }: NodeProps<Node<RootNodeData, 'rootNode'>>) {
  const { t } = useTranslation()
  return (
    <div className="w-[360px] rounded-2xl border-2 border-primary/80 bg-card text-card-foreground shadow-md">
      <div className="p-4 space-y-3">
        <div className="flex items-start gap-3">
          <img
            src="/images/ast-logo.png"
            alt="PT. AST"
            className="h-9 w-9 shrink-0 rounded-lg border border-border object-contain bg-background p-1"
          />
          <div className="min-w-0 flex-1">
            <div className="font-bold text-sm tracking-tight">
              {t('reference.catalog.rootTitle')}
            </div>
            <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
              Patokan Tarif Master (USD) · General Quotation
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <Badge variant="secondary" className="tabular-nums">
            I: {data.counts.I}
          </Badge>
          <Badge variant="secondary" className="tabular-nums">
            II: {data.counts.II}
          </Badge>
          <Badge variant="secondary" className="tabular-nums">
            III: {data.counts.III}
          </Badge>
          <span className="ml-auto font-mono text-muted-foreground tabular-nums">
            {data.totalItems} item
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="nodrag w-full h-8 rounded-full text-xs gap-1.5"
          disabled={data.quotationBusy}
          onClick={data.onDownloadQuotation}
        >
          <Download className="size-3.5" />
          {data.quotationBusy ? t('invoices.downloading') : t('reference.catalog.downloadQuotation')}
        </Button>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2.5 !w-2.5 !border-2 !border-background !bg-foreground"
      />
    </div>
  )
}

function SectionTariffNode({ data }: NodeProps<Node<SectionNodeData, 'sectionNode'>>) {
  const { t } = useTranslation()
  return (
    <div className="w-[465px] rounded-2xl border border-border bg-card text-card-foreground shadow-sm overflow-hidden">
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2.5 !w-2.5 !border-2 !border-background !bg-foreground"
      />

      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-muted/40 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Badge variant="default" className="font-mono text-xs shrink-0">
            {data.section}
          </Badge>
          <span className="text-xs font-semibold truncate">{SECTION_TITLES[data.section]}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-muted-foreground tabular-nums">{data.itemCount}</span>
          {data.canManage && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="nodrag size-6 rounded-full"
              aria-label={t('reference.catalog.addItem')}
              onClick={() => data.onAddItem(data.section)}
            >
              <Plus className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="nodrag nowheel max-h-[500px] overflow-y-auto divide-y divide-border/50 p-2 space-y-1">
        {data.groups.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            {t('reference.catalog.noItems')}
          </div>
        ) : (
          data.groups.map((group) => {
            if (group.subEntries && group.subEntries.length > 0) {
              return (
                <div key={group.key} className="pt-1.5 pb-1 first:pt-0">
                  <div className="flex items-baseline gap-1.5 px-2.5 py-1">
                    <span className="text-[11px] font-bold text-foreground shrink-0">
                      {group.number}
                    </span>
                    <span className="text-xs font-semibold text-foreground leading-snug">
                      {group.title}
                    </span>
                  </div>
                  <CanvasSubEntryList
                    entries={group.subEntries}
                    selectedItemId={data.selectedItemId}
                    canManage={data.canManage}
                    savingItemId={data.savingItemId}
                    onSelectItem={data.onSelectItem}
                    onQuickMultiplier={data.onQuickMultiplier}
                  />
                </div>
              )
            }

            if (!group.item) return null
            return (
              <div key={group.key} className="pt-1 first:pt-0">
                <CanvasLeafItem
                  item={group.item}
                  prefix={group.number}
                  label={group.title}
                  subtitle={group.subtitle}
                  rateOverride={group.rateLabelOverride}
                  note={group.note}
                  selected={group.item.id === data.selectedItemId}
                  canManage={data.canManage}
                  savingItemId={data.savingItemId}
                  onSelect={data.onSelectItem}
                  onQuickMultiplier={data.onQuickMultiplier}
                />
                {group.staticSubs && group.staticSubs.length > 0 && (
                  <div className="mt-0.5 ml-6 mb-1 space-y-0.5 border-l border-border/70 pl-2">
                    {group.staticSubs.map((s) => (
                      <div
                        key={s.prefix + s.label}
                        className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground"
                      >
                        <span>
                          <span className="font-medium mr-1">{s.prefix}</span>
                          {s.label}
                        </span>
                        <span className="font-mono text-[10px] italic shrink-0">
                          {s.rateText}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {data.section === 'I' && (
        <Handle
          type="source"
          id="escort-out"
          position={Position.Bottom}
          className="!h-2.5 !w-2.5 !border-2 !border-background !bg-foreground"
        />
      )}
    </div>
  )
}

function EscortTiersNode({ data }: NodeProps<Node<EscortNodeData, 'escortTableNode'>>) {
  const { t } = useTranslation()
  const selected = !!data.escortItem && data.escortItem.id === data.selectedItemId
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={data.onSelectEscort}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          data.onSelectEscort()
        }
      }}
      className={`w-[580px] rounded-2xl border bg-card text-card-foreground shadow-sm overflow-hidden cursor-pointer ${
        selected ? 'border-foreground ring-1 ring-foreground/20' : 'border-border'
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2.5 !w-2.5 !border-2 !border-background !bg-foreground"
      />
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-muted/40 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Anchor className="size-4 text-foreground shrink-0" />
          <div>
            <div className="text-xs font-semibold">
              Jasa Layanan Tarif Tunda Kapal di Perairan Wajib Pandu
            </div>
            <div className="text-[11px] text-muted-foreground">
              (2.17 × Fixed Rate IDR) + (2.17 × Variable Rate IDR × GT) · Min. 2.17 hours/way
            </div>
          </div>
        </div>
      </div>

      <div className="nodrag p-3 overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-b border-border/70 text-muted-foreground">
              <th className="py-1 text-left font-medium">Gross Tonage (GT)</th>
              <th className="py-1 text-right font-medium">{t('reference.catalog.foreignTariff')}</th>
              <th className="py-1 text-right font-medium">{t('reference.catalog.domesticTariff')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50 font-mono tabular-nums">
            {getEffectiveEscortTiers(data.escortItem).map((tier) => (
              <tr key={tier.label}>
                <td className="py-1 pr-2 font-sans font-medium">{tier.label}</td>
                <td className="py-1 text-right">
                  Rp {tier.foreign_fixed.toLocaleString('de-DE')} + {tier.foreign_var}/GT
                </td>
                <td className="py-1 text-right">
                  Rp {tier.domestic_fixed.toLocaleString('de-DE')} + {tier.domestic_var}/GT
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const NODE_TYPES: NodeTypes = {
  rootNode: RootQuotationNode,
  sectionNode: SectionTariffNode,
  escortTableNode: EscortTiersNode,
}

// ============================================================================
// 4. PANEL PERHITUNGAN & EDIT LANGSUNG DI SAMPING KANVAS (INLINE INSPECTOR)
// ============================================================================

function TariffInspectorContent({
  item,
  canManage,
  canSeeFee,
  onDeleteItem,
  onClose,
}: {
  item: ServiceItem
  canManage: boolean
  canSeeFee: boolean
  onDeleteItem: (item: ServiceItem) => void
  onClose?: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const cfg = item.formula_config ?? {}
  const usdPriceRow = getGeneralUsdPrice(item)

  const [name, setName] = useState(item.name)
  const [unitPriceUsd, setUnitPriceUsd] = useState(usdPriceRow?.unit_price ?? '')
  const [multiplierPct, setMultiplierPct] = useState(readMultiplierPct(cfg))
  const [ratePerGt, setRatePerGt] = useState(cfg.rate_per_gt != null ? String(cfg.rate_per_gt) : '')
  const [periodDays, setPeriodDays] = useState(
    cfg.period_days != null ? String(cfg.period_days) : '',
  )
  const [fixedFee, setFixedFee] = useState(cfg.fixed_fee != null ? String(cfg.fixed_fee) : '')
  const [varRate, setVarRate] = useState(cfg.var_rate != null ? String(cfg.var_rate) : '')
  const [minPerTrip, setMinPerTrip] = useState(
    cfg.min_per_trip != null ? String(cfg.min_per_trip) : '',
  )
  const [minHoursPerWay, setMinHoursPerWay] = useState(
    cfg.min_hours_per_way != null ? String(cfg.min_hours_per_way) : '',
  )
  const [defaultFeePct, setDefaultFeePct] = useState(item.default_fee_pct ?? '')
  const [vtsTiers, setVtsTiers] = useState<VtsTierRow[]>(() => getEffectiveVtsTiers(item))
  const [escortTiers, setEscortTiers] = useState<EscortTierRow[]>(() =>
    getEffectiveEscortTiers(item),
  )
  const [customExpr, setCustomExpr] = useState(
    typeof cfg.expression === 'string' ? cfg.expression : '',
  )

  // State simulasi interaktif "berapa × berapa"
  const [simGt, setSimGt] = useState('2000')
  const [simDays, setSimDays] = useState(String(cfg.period_days ?? 10))
  const [simTrips, setSimTrips] = useState('2')
  const [simHours, setSimHours] = useState(String(cfg.min_hours_per_way ?? '2.17'))

  const save = useMutation({
    mutationFn: async () => {
      const nextConfig: FormulaConfig = { ...(item.formula_config ?? {}) }
      if (isFormulaItem(item)) {
        if (hasMultiplier(item)) {
          if (multiplierPct.trim() !== '') {
            nextConfig.multiplier_pct = multiplierPct.trim()
          } else {
            delete nextConfig.multiplier_pct
          }
        } else {
          delete nextConfig.multiplier_pct
        }
        if (item.pricing_type === 'gt_block_rate') {
          if (ratePerGt.trim() !== '') nextConfig.rate_per_gt = ratePerGt.trim()
          if (periodDays.trim() !== '') nextConfig.period_days = Number(periodDays)
        } else if (item.pricing_type === 'fixed_plus_gt_min') {
          if (fixedFee.trim() !== '') nextConfig.fixed_fee = fixedFee.trim()
          if (varRate.trim() !== '') nextConfig.var_rate = varRate.trim()
          if (minPerTrip.trim() !== '') nextConfig.min_per_trip = minPerTrip.trim()
        } else if (item.pricing_type === 'tiered_gt_hourly') {
          if (minHoursPerWay.trim() !== '') nextConfig.min_hours_per_way = minHoursPerWay.trim()
          nextConfig.tiers = escortTiers.map((tier) => ({
            min_gt: tier.min_gt,
            max_gt: tier.max_gt,
            label: tier.label,
            foreign_fixed: String(tier.foreign_fixed),
            foreign_var: String(tier.foreign_var),
            domestic_fixed: String(tier.domestic_fixed),
            domestic_var: String(tier.domestic_var),
          }))
        } else if (item.pricing_type === 'tiered_gt_flat') {
          nextConfig.tariff_currency = 'USD'
          nextConfig.tiers = vtsTiers.map((tier) => ({
            min_gt: tier.min_gt,
            max_gt: tier.max_gt,
            label: tier.label,
            foreign_rate: tier.foreign_rate,
            domestic_rate: tier.domestic_rate,
          }))
        } else if (item.pricing_type === 'custom_formula') {
          nextConfig.expression = customExpr.trim()
        }
      }

      const payload: Record<string, unknown> = {
        name: name.trim() || item.name,
        formulaConfig: Object.keys(nextConfig).length > 0 ? nextConfig : null,
      }
      if (item.pricing_type === 'cost_plus_percent' && (canSeeFee || defaultFeePct.trim() !== '')) {
        payload.defaultFeePct = defaultFeePct.trim() === '' ? null : defaultFeePct.trim()
      }

      await api.put(`/service-items/${item.id}`, payload)

      // Untuk item Harga Tetap USD, langsung simpan patokan harga USD tanpa Diskon & tanpa Valid From manual
      if (item.pricing_type === 'fixed_unit' && unitPriceUsd.trim() !== '') {
        if (usdPriceRow) {
          await api.put(`/service-item-prices/${usdPriceRow.id}`, {
            unitPrice: unitPriceUsd.trim(),
            discountPct: null,
          })
        } else {
          await api.post(`/service-items/${item.id}/prices`, {
            clientId: null,
            currency: 'USD',
            unitPrice: unitPriceUsd.trim(),
            discountPct: null,
            validFrom: '2025-01-01',
            validTo: null,
          })
        }
      }
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const section: QuotationSection =
    item.quotation_section === 'II' || item.quotation_section === 'III'
      ? item.quotation_section
      : 'I'
  const showFormulaFields = isFormulaItem(item)
  const formulaLines = getFormulaLines(item)
  const simulation = buildStepByStepCalculation(item, {
    gt: Number(simGt),
    days: Number(simDays),
    trips: Number(simTrips),
    hours: Number(simHours),
    multiplierPct: Number(multiplierPct),
    ratePerGt,
    periodDays,
    fixedFee,
    varRate,
    minPerTrip,
    minHours: minHoursPerWay,
    expression: customExpr,
  })

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="default" className="font-mono text-[11px]">
              Bagian {section}
            </Badge>
            <Badge variant="outline" className="text-[10px] font-normal">
              {getPricingMethodLabel(item.pricing_type)}
            </Badge>
          </div>
          <div className="text-sm font-semibold text-foreground leading-snug">{item.name}</div>
        </div>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 rounded-full shrink-0"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      {/* Papan Rumus & Simulasi Langkah-demi-Langkah ("berapa × berapa") */}
      {(formulaLines.length > 0 || item.pricing_type === 'cost_plus_percent') && (
        <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Calculator className="size-3.5 text-muted-foreground" />
            <span>Rumus &amp; Simulasi Perhitungan</span>
          </div>

          {formulaLines.length > 0 && (
            <div className="space-y-0.5 font-mono text-[11px] text-foreground/90">
              {formulaLines.map((line, idx) => (
                <div key={idx}>{line}</div>
              ))}
            </div>
          )}

          {item.pricing_type === 'cost_plus_percent' && (
            <div className="font-mono text-[11px] text-foreground/90">
              Total = Tagihan Aktual + ({defaultFeePct || item.default_fee_pct || '15'}% × Tagihan Aktual)
            </div>
          )}

          {showFormulaFields && (
            <div className="pt-2 border-t border-border/60 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="grid gap-1">
                  <Label htmlFor="sim-gt" className="text-[10px] text-muted-foreground">
                    Contoh GT Kapal
                  </Label>
                  <Input
                    id="sim-gt"
                    type="number"
                    min={1}
                    className="h-7 text-xs font-mono bg-background"
                    value={simGt}
                    onChange={(e) => setSimGt(e.target.value)}
                  />
                </div>
                {(item.pricing_type === 'gt_block_rate' || item.pricing_type === 'custom_formula') && (
                  <div className="grid gap-1">
                    <Label htmlFor="sim-days" className="text-[10px] text-muted-foreground">
                      Jumlah Hari
                    </Label>
                    <Input
                      id="sim-days"
                      type="number"
                      min={1}
                      className="h-7 text-xs font-mono bg-background"
                      value={simDays}
                      onChange={(e) => setSimDays(e.target.value)}
                    />
                  </div>
                )}
                {(item.pricing_type === 'fixed_plus_gt_min' || item.pricing_type === 'custom_formula') && (
                  <div className="grid gap-1">
                    <Label htmlFor="sim-trips" className="text-[10px] text-muted-foreground">
                      {item.pricing_type === 'custom_formula' ? 'Trip / Qty' : 'Jumlah Trip (Arr+Dep)'}
                    </Label>
                    <Input
                      id="sim-trips"
                      type="number"
                      min={1}
                      className="h-7 text-xs font-mono bg-background"
                      value={simTrips}
                      onChange={(e) => setSimTrips(e.target.value)}
                    />
                  </div>
                )}
                {(item.pricing_type === 'tiered_gt_hourly' || item.pricing_type === 'custom_formula') && (
                  <div className="grid gap-1">
                    <Label htmlFor="sim-hours" className="text-[10px] text-muted-foreground">
                      {item.pricing_type === 'custom_formula' ? 'Jam' : 'Jam Tunda / Arah'}
                    </Label>
                    <Input
                      id="sim-hours"
                      type="number"
                      step="0.01"
                      min={0.5}
                      className="h-7 text-xs font-mono bg-background"
                      value={simHours}
                      onChange={(e) => setSimHours(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {simulation && (
                <div className="rounded-lg bg-background p-2.5 border border-border/70 space-y-1">
                  {simulation.steps.map((step, idx) => (
                    <div key={idx} className="font-mono text-[10px] text-muted-foreground">
                      {step}
                    </div>
                  ))}
                  <div className="pt-1 border-t border-border/50 font-mono text-xs font-bold text-foreground">
                    Hasil: {simulation.totalLabel}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Form Edit Langsung (Nama + Harga USD / Parameter Rumus) */}
      <form
        className="space-y-3 border-t border-border/70 pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (canManage) save.mutate()
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="insp-name" className="text-xs">
            Nama Layanan
          </Label>
          <Input
            id="insp-name"
            disabled={!canManage}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {/* Harga Patokan USD Langsung untuk item Harga Tetap */}
        {item.pricing_type === 'fixed_unit' && (
          <div className="grid gap-1.5">
            <Label htmlFor="insp-price-usd" className="text-xs">
              Harga Patokan (USD)
            </Label>
            <Input
              id="insp-price-usd"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              disabled={!canManage}
              className="font-mono"
              value={unitPriceUsd}
              onChange={(e) => setUnitPriceUsd(e.target.value)}
            />
          </div>
        )}

        {/* Pengali tarif (%) hanya muncul untuk item yang memang punya pengali % di PDF */}
        {hasMultiplier(item) && (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="insp-mult" className="text-xs">
                {t('reference.catalog.multiplierLabel')}
              </Label>
              <Input
                id="insp-mult"
                type="number"
                min={0}
                max={1000}
                step="0.01"
                disabled={!canManage}
                value={multiplierPct}
                onChange={(e) => setMultiplierPct(e.target.value)}
              />
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-1.5">
                {['100', '80', '50'].map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    variant={multiplierPct === preset ? 'default' : 'outline'}
                    size="sm"
                    className="h-7 rounded-full px-2.5 font-mono text-xs"
                    onClick={() => setMultiplierPct(preset)}
                  >
                    {preset}%
                  </Button>
                ))}
              </div>
            )}
          </>
        )}

        {item.pricing_type === 'gt_block_rate' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="insp-rate-gt" className="text-xs">
                Tarif / GT (USD)
              </Label>
              <Input
                id="insp-rate-gt"
                type="number"
                step="0.001"
                disabled={!canManage}
                value={ratePerGt}
                onChange={(e) => setRatePerGt(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="insp-period" className="text-xs">
                Blok Hari
              </Label>
              <Input
                id="insp-period"
                type="number"
                min={1}
                disabled={!canManage}
                value={periodDays}
                onChange={(e) => setPeriodDays(e.target.value)}
              />
            </div>
          </div>
        )}

        {item.pricing_type === 'fixed_plus_gt_min' && (
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="insp-fixed" className="text-xs">
                  Tarif Tetap (USD)
                </Label>
                <Input
                  id="insp-fixed"
                  type="number"
                  step="0.01"
                  disabled={!canManage}
                  value={fixedFee}
                  onChange={(e) => setFixedFee(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="insp-var" className="text-xs">
                  Tarif Variabel / GT (USD)
                </Label>
                <Input
                  id="insp-var"
                  type="number"
                  step="0.001"
                  disabled={!canManage}
                  value={varRate}
                  onChange={(e) => setVarRate(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="insp-min-trip" className="text-xs">
                Minimum / Trip (USD)
              </Label>
              <Input
                id="insp-min-trip"
                type="number"
                step="0.01"
                disabled={!canManage}
                value={minPerTrip}
                onChange={(e) => setMinPerTrip(e.target.value)}
              />
            </div>
          </div>
        )}

        {item.pricing_type === 'tiered_gt_hourly' && (
          <div className="space-y-3">
            <div className="grid gap-1.5">
              <Label htmlFor="insp-min-hours" className="text-xs">
                Minimum Jam / Arah
              </Label>
              <Input
                id="insp-min-hours"
                type="number"
                step="0.01"
                disabled={!canManage}
                value={minHoursPerWay}
                onChange={(e) => setMinHoursPerWay(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Tabel 8-Tier BP Batam (IDR / Jam)</Label>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {escortTiers.map((tier, idx) => (
                  <div
                    key={tier.label}
                    className="rounded-lg border border-border/70 bg-muted/30 p-2 space-y-1.5"
                  >
                    <div className="text-[11px] font-semibold text-foreground">{tier.label} GT</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <span className="text-[10px] text-muted-foreground">Asing Tetap (Rp)</span>
                        <Input
                          type="number"
                          disabled={!canManage}
                          className="h-7 text-[11px] font-mono bg-background"
                          value={tier.foreign_fixed}
                          onChange={(e) =>
                            setEscortTiers((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, foreign_fixed: Number(e.target.value) || 0 } : row,
                              ),
                            )
                          }
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground">Asing Var/GT (Rp)</span>
                        <Input
                          type="number"
                          disabled={!canManage}
                          className="h-7 text-[11px] font-mono bg-background"
                          value={tier.foreign_var}
                          onChange={(e) =>
                            setEscortTiers((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, foreign_var: Number(e.target.value) || 0 } : row,
                              ),
                            )
                          }
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground">Domestik Tetap (Rp)</span>
                        <Input
                          type="number"
                          disabled={!canManage}
                          className="h-7 text-[11px] font-mono bg-background"
                          value={tier.domestic_fixed}
                          onChange={(e) =>
                            setEscortTiers((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, domestic_fixed: Number(e.target.value) || 0 } : row,
                              ),
                            )
                          }
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground">Domestik Var/GT (Rp)</span>
                        <Input
                          type="number"
                          disabled={!canManage}
                          className="h-7 text-[11px] font-mono bg-background"
                          value={tier.domestic_var}
                          onChange={(e) =>
                            setEscortTiers((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, domestic_var: Number(e.target.value) || 0 } : row,
                              ),
                            )
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {item.pricing_type === 'tiered_gt_flat' && (
          <div className="space-y-2">
            <Label className="text-xs">Tarif Schedule I – III (USD)</Label>
            <div className="space-y-1.5">
              {vtsTiers.map((tier, idx) => (
                <div
                  key={tier.label}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5"
                >
                  <div className="min-w-0 text-[11px]">
                    <span className="font-semibold">Schedule {['I', 'II', 'III'][idx] ?? idx + 1}</span>
                    <div className="text-[10px] text-muted-foreground">{tier.label}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] text-muted-foreground">USD</span>
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      disabled={!canManage}
                      className="h-7 w-24 text-xs font-mono bg-background"
                      value={tier.foreign_rate}
                      onChange={(e) =>
                        setVtsTiers((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, foreign_rate: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {item.pricing_type === 'custom_formula' && (
          <div className="space-y-2">
            <Label htmlFor="insp-custom-expr" className="text-xs">
              Ekspresi Rumus Bebas (hasil dalam USD)
            </Label>
            <Input
              id="insp-custom-expr"
              disabled={!canManage}
              className="font-mono text-xs"
              placeholder="Contoh: (GT * 0.05) + 150"
              value={customExpr}
              onChange={(e) => setCustomExpr(e.target.value)}
            />
            {canManage && (
              <div className="flex flex-wrap gap-1">
                {CUSTOM_FORMULA_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    title={v.desc}
                    onClick={() =>
                      setCustomExpr((prev) => (prev ? `${prev} ${v.token}` : v.token))
                    }
                    className="rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] hover:bg-accent"
                  >
                    + {v.token}
                  </button>
                ))}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground">
              Mendukung <code>+ - * / ( )</code>, <code>ceil()</code>, <code>max()</code>, <code>min()</code>.
            </p>
          </div>
        )}

        {item.pricing_type === 'cost_plus_percent' && canSeeFee && (
          <div className="grid gap-1.5">
            <Label htmlFor="insp-fee" className="text-xs">
              Handling Fee (%)
            </Label>
            <Input
              id="insp-fee"
              type="number"
              step="0.01"
              disabled={!canManage}
              value={defaultFeePct}
              onChange={(e) => setDefaultFeePct(e.target.value)}
            />
          </div>
        )}

        {item.pricing_type === 'ad_hoc' && (
          <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            Tarif ditentukan sesuai kasus / permintaan saat pembuatan Job Order atau Invoice.
          </p>
        )}

        {canManage && (
          <div className="flex items-center gap-2 pt-1">
            <Button
              type="submit"
              size="sm"
              className="flex-1 rounded-full gap-1.5"
              disabled={save.isPending}
            >
              <Save className="size-3.5" />
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-full text-destructive hover:text-destructive shrink-0"
              title="Hapus item"
              aria-label="Hapus item"
              onClick={() => onDeleteItem(item)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        )}
      </form>
    </div>
  )
}

// ============================================================================
// 5. KOMPONEN UTAMA KANVAS TARIF (MAIN CANVAS COMPONENT)
// ============================================================================

export default function TariffCanvasView({
  items,
  canManage,
  canSeeFee,
  onAddItem,
  onDeleteItem,
  onDownloadQuotation,
  quotationBusy,
}: TariffCanvasViewProps) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const isMobile = useIsMobile()
  const containerRef = useRef<HTMLDivElement>(null)

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [savingItemId, setSavingItemId] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)

  const callbacksRef = useRef({ onAddItem, onDownloadQuotation })
  useEffect(() => {
    callbacksRef.current = { onAddItem, onDownloadQuotation }
  }, [onAddItem, onDownloadQuotation])

  const handleAddFromNode = useCallback((section: QuotationSection) => {
    callbacksRef.current.onAddItem(section)
  }, [])

  const handleDownloadFromNode = useCallback(() => {
    callbacksRef.current.onDownloadQuotation()
  }, [])

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId],
  )

  const grouped = useMemo(() => {
    const map: Record<QuotationSection, ServiceItem[]> = { I: [], II: [], III: [] }
    for (const item of items) {
      const sec: QuotationSection =
        item.quotation_section === 'II' || item.quotation_section === 'III'
          ? item.quotation_section
          : 'I'
      map[sec].push(item)
    }
    return map
  }, [items])

  const pdfGroups = useMemo(
    () => ({
      I: buildPdfSectionGroups('I', grouped.I),
      II: buildPdfSectionGroups('II', grouped.II),
      III: buildPdfSectionGroups('III', grouped.III),
    }),
    [grouped],
  )

  const escortItem = useMemo(
    () =>
      items.find((i) => i.code === 'ESCORT-TUG' || i.pricing_type === 'tiered_gt_hourly') ?? null,
    [items],
  )

  const { mutate: runQuickMultiplier } = useMutation({
    mutationFn: ({ item, nextPct }: { item: ServiceItem; nextPct: string }) => {
      setSavingItemId(item.id)
      const nextConfig: FormulaConfig = {
        ...(item.formula_config ?? {}),
        multiplier_pct: nextPct,
      }
      return api.put(`/service-items/${item.id}`, { formulaConfig: nextConfig })
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
    onSettled: () => setSavingItemId(null),
  })

  const handleQuickMultiplier = useCallback(
    (item: ServiceItem, nextPct: string) => {
      runQuickMultiplier({ item, nextPct })
    },
    [runQuickMultiplier],
  )

  const handleSelectItem = useCallback((item: ServiceItem) => {
    setSelectedItemId(item.id)
    setContextMenu(null)
  }, [])

  const handleSelectEscort = useCallback(() => {
    if (escortItem) setSelectedItemId(escortItem.id)
    setContextMenu(null)
  }, [escortItem])

  useEffect(() => {
    if (!contextMenu) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [contextMenu])

  const computedNodes: TariffNode[] = useMemo(
    () => [
      {
        id: 'root',
        type: 'rootNode',
        position: INITIAL_POSITIONS.root,
        data: {
          totalItems: items.length,
          counts: {
            I: grouped.I.length,
            II: grouped.II.length,
            III: grouped.III.length,
          },
          quotationBusy,
          onDownloadQuotation: handleDownloadFromNode,
        },
      },
      ...QUOTATION_SECTIONS.map((sec) => ({
        id: `sec-${sec}`,
        type: 'sectionNode' as const,
        position: INITIAL_POSITIONS[`sec-${sec}`],
        data: {
          section: sec,
          groups: pdfGroups[sec],
          itemCount: grouped[sec].length,
          selectedItemId,
          canManage,
          savingItemId,
          onSelectItem: handleSelectItem,
          onAddItem: handleAddFromNode,
          onQuickMultiplier: handleQuickMultiplier,
        },
      })),
      {
        id: 'escort-tiers',
        type: 'escortTableNode',
        position: INITIAL_POSITIONS['escort-tiers'],
        data: {
          escortItem,
          selectedItemId,
          onSelectEscort: handleSelectEscort,
        },
      },
    ],
    [
      canManage,
      escortItem,
      grouped,
      handleAddFromNode,
      handleDownloadFromNode,
      handleQuickMultiplier,
      handleSelectEscort,
      handleSelectItem,
      items.length,
      pdfGroups,
      quotationBusy,
      savingItemId,
      selectedItemId,
    ],
  )

  const initialEdges: Edge[] = useMemo(
    () => [
      {
        id: 'root-to-I',
        source: 'root',
        target: 'sec-I',
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed },
      },
      {
        id: 'root-to-II',
        source: 'root',
        target: 'sec-II',
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed },
      },
      {
        id: 'root-to-III',
        source: 'root',
        target: 'sec-III',
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed },
      },
      {
        id: 'I-to-escort',
        source: 'sec-I',
        sourceHandle: 'escort-out',
        target: 'escort-tiers',
        type: 'smoothstep',
        label: 'Tarif Tunda 8-Tier BP Batam',
        animated: true,
        markerEnd: { type: MarkerType.ArrowClosed },
      },
    ],
    [],
  )

  const [nodes, setNodes, onNodesChange] = useNodesState<TariffNode>(computedNodes)
  const [edges, , onEdgesChange] = useEdgesState<Edge>(initialEdges)

  useEffect(() => {
    setNodes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]))
      return computedNodes.map((next) => {
        const existing = byId.get(next.id)
        if (!existing) return next
        return {
          ...existing,
          type: next.type,
          data: next.data,
        } as TariffNode
      })
    })
  }, [computedNodes, setNodes])

  // --- A. Fallback Mobile (<768px) ---
  if (isMobile) {
    return (
      <div className="space-y-4" data-testid="tariff-canvas-mobile">
        <div className="rounded-2xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
          <Sparkles className="size-4 shrink-0" />
          <span>Ketuk item di bawah untuk melihat rumus perhitungan dan mengubah tarif USD.</span>
        </div>

        {QUOTATION_SECTIONS.map((sec) => (
          <Card key={sec} className="rounded-2xl shadow-2xs">
            <CardHeader className="border-b border-border/70 bg-muted/30 py-3 px-4 flex flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Badge variant="default" className="font-mono text-xs shrink-0">
                  {sec}
                </Badge>
                <CardTitle className="text-xs font-semibold truncate">
                  {SECTION_TITLES[sec]}
                </CardTitle>
              </div>
              {canManage && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7 rounded-full shrink-0"
                  onClick={() => onAddItem(sec)}
                >
                  <Plus className="size-4" />
                </Button>
              )}
            </CardHeader>
            <CardContent className="divide-y divide-border/60 p-2 space-y-1">
              {pdfGroups[sec].map((group) =>
                group.subEntries && group.subEntries.length > 0 ? (
                  <div key={group.key} className="pt-1.5">
                    <div className="px-2 py-1 text-xs font-semibold">
                      {group.number} {group.title}
                    </div>
                    <CanvasSubEntryList
                      entries={group.subEntries}
                      selectedItemId={selectedItemId}
                      canManage={canManage}
                      savingItemId={savingItemId}
                      onSelectItem={handleSelectItem}
                      onQuickMultiplier={handleQuickMultiplier}
                    />
                  </div>
                ) : group.item ? (
                  <CanvasLeafItem
                    key={group.key}
                    item={group.item}
                    prefix={group.number}
                    label={group.title}
                    subtitle={group.subtitle}
                    rateOverride={group.rateLabelOverride}
                    note={group.note}
                    selected={group.item.id === selectedItemId}
                    canManage={canManage}
                    savingItemId={savingItemId}
                    onSelect={handleSelectItem}
                    onQuickMultiplier={handleQuickMultiplier}
                  />
                ) : null,
              )}
            </CardContent>
          </Card>
        ))}

        <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItemId(null)}>
          <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Perhitungan &amp; Tarif</DialogTitle>
              <DialogDescription>{selectedItem?.name ?? ''}</DialogDescription>
            </DialogHeader>
            {selectedItem && (
              <TariffInspectorContent
                key={`${selectedItem.id}-${readMultiplierPct(selectedItem.formula_config)}-${getGeneralUsdPrice(selectedItem)?.unit_price ?? ''}`}
                item={selectedItem}
                canManage={canManage}
                canSeeFee={canSeeFee}
                onDeleteItem={(it) => {
                  setSelectedItemId(null)
                  onDeleteItem(it)
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  // --- B. Desktop Infinite Canvas + Papan Perhitungan & Edit di Samping ---
  return (
    <div className="space-y-3" data-testid="tariff-canvas-view">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs shadow-2xs">
        <span className="text-muted-foreground">
          Klik item mana saja di kanvas untuk melihat rincian hitungan (&ldquo;berapa × berapa&rdquo;) dan mengubah tarif USD langsung di papan samping.
        </span>
        {canManage && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 rounded-full px-3 text-xs gap-1"
            onClick={() => onAddItem('I')}
          >
            <Plus className="size-3.5" />
            {t('reference.catalog.addItem')}
          </Button>
        )}
      </div>

      <div className="relative flex gap-4">
        <div
          ref={containerRef}
          className="ast-flow-canvas relative h-[74vh] min-h-[620px] flex-1 overflow-hidden rounded-2xl border border-border bg-background shadow-2xs"
        >
          <ReactFlow<TariffNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            fitView
            fitViewOptions={{ padding: 0.12 }}
            minZoom={0.3}
            maxZoom={1.75}
            onPaneClick={() => setContextMenu(null)}
            onMoveStart={() => setContextMenu(null)}
            onPaneContextMenu={(e) => {
              e.preventDefault()
              const rect = containerRef.current?.getBoundingClientRect()
              if (!rect) return
              const relX = Math.min(Math.max(8, e.clientX - rect.left), Math.max(8, rect.width - 250))
              const relY = Math.min(Math.max(8, e.clientY - rect.top), Math.max(8, rect.height - 150))
              setContextMenu({ x: relX, y: relY })
            }}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
            <Controls showInteractive={false} />
            <MiniMap zoomable pannable />
          </ReactFlow>

          {contextMenu && (
            <div
              style={{ left: contextMenu.x, top: contextMenu.y }}
              className="absolute z-30 w-60 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
              role="menu"
              data-testid="tariff-canvas-context-menu"
            >
              {canManage ? (
                QUOTATION_SECTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null)
                      onAddItem(sec)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-accent"
                  >
                    <Plus className="size-3.5 shrink-0" />
                    <span className="truncate">{t(`reference.catalog.sectionsShort.${sec}`)}</span>
                  </button>
                ))
              ) : (
                <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  Perhitungan &amp; Tarif
                </div>
              )}
            </div>
          )}
        </div>

        {/* Papan Perhitungan & Edit Tarif di Luar Card Kanvas */}
        <aside className="w-80 xl:w-96 shrink-0 rounded-2xl border border-border bg-card p-4 shadow-2xs self-start sticky top-4 max-h-[74vh] overflow-y-auto">
          <div className="mb-3 flex items-center gap-2 border-b border-border/70 pb-2.5">
            <SlidersHorizontal className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Perhitungan &amp; Edit Tarif (USD)</h2>
          </div>

          {selectedItem ? (
            <TariffInspectorContent
              key={`${selectedItem.id}-${readMultiplierPct(selectedItem.formula_config)}-${getGeneralUsdPrice(selectedItem)?.unit_price ?? ''}`}
              item={selectedItem}
              canManage={canManage}
              canSeeFee={canSeeFee}
              onDeleteItem={(it) => {
                setSelectedItemId(null)
                onDeleteItem(it)
              }}
              onClose={() => setSelectedItemId(null)}
            />
          ) : (
            <p className="py-8 text-center text-xs leading-relaxed text-muted-foreground">
              Klik salah satu item tarif di kanvas untuk melihat rincian rumus, simulasi hitungan (&ldquo;berapa × berapa&rdquo;), dan langsung mengubah harga USD atau parameter rumusnya di sini.
            </p>
          )}
        </aside>
      </div>
    </div>
  )
}
