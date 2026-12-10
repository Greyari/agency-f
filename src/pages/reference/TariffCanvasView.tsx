/**
 * ============================================================================
 * @file TariffCanvasView.tsx
 * @description Kanvas interaktif tak terbatas (`@xyflow/react`) untuk Daftar Tarif
 *              PT. AST: simpul akar General Quotation terhubung ke Bagian I, II,
 *              III serta tabel jadwal resmi 8-Tier Escort Tug BP Batam
 *              (`GR (Gross Ton)`), pengeditan inline `multiplier_pct` (`100%`/`50%`),
 *              menu klik-kanan tambah item tarif ke bagian mana saja, laci Inspektor
 *              Tarif di sisi kanan, serta fallback mobile (`<768px`) responsif.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Pengelompokan & Layout Node: Memetakan `items` (`ServiceItem[]`) ke 3 simpul
 *    bagian (`I`, `II`, `III`), simpul akar AST, dan simpul jadwal Escort Tug
 *    BP Batam 8-tier dengan posisi node yang persisten selama drag.
 * 2. Mutasi Formula & Tarif: Mengirim `PUT /service-items/{id}` untuk pembaruan
 *    inline `multiplier_pct` maupun penyuntingan `formulaConfig` / `defaultFeePct`
 *    dari Inspektor Tarif, lalu menginvalidasi cache `['service-items']`.
 * 3. Responsivitas Mobile: Pada layar `<768px`, menampilkan daftar kartu terstruktur
 *    per bagian + modal Inspektor tanpa overflow horizontal.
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
  Download,
  ExternalLink,
  Pencil,
  Percent,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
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

// ============================================================================
// 1. KONSTANTA JADWAL RESMI BP BATAM & HELPER FORMULA (CONSTANTS & HELPERS)
// ============================================================================

const QUOTATION_SECTIONS: QuotationSection[] = ['I', 'II', 'III']

const BP_BATAM_ESCORT_TIERS = [
  { label: '0 – 3,500 GR', foreignFixed: '3062400', foreignVar: '120', domesticFixed: '481500', domesticVar: '10' },
  { label: '3,501 – 8,000 GR', foreignFixed: '7431600', foreignVar: '120', domesticFixed: '750000', domesticVar: '10' },
  { label: '8,001 – 14,000 GR', foreignFixed: '11233200', foreignVar: '120', domesticFixed: '1166000', domesticVar: '10' },
  { label: '14,001 – 18,000 GR', foreignFixed: '14902800', foreignVar: '120', domesticFixed: '1577500', domesticVar: '10' },
  { label: '18,001 – 26,000 GR', foreignFixed: '23047200', foreignVar: '120', domesticFixed: '2333000', domesticVar: '10' },
  { label: '26,001 – 40,000 GR', foreignFixed: '24486000', foreignVar: '120', domesticFixed: '2660500', domesticVar: '10' },
  { label: '40,001 – 75,000 GR', foreignFixed: '25786400', foreignVar: '120', domesticFixed: '3031000', domesticVar: '10' },
  { label: '> 75,000 GR', foreignFixed: '30927600', foreignVar: '120', domesticFixed: '3616500', domesticVar: '10' },
] as const

const INITIAL_POSITIONS: Record<string, { x: number; y: number }> = {
  root: { x: 420, y: 20 },
  'sec-I': { x: 20, y: 220 },
  'sec-II': { x: 430, y: 220 },
  'sec-III': { x: 840, y: 220 },
  'escort-tiers': { x: 20, y: 740 },
}

const isFormulaItem = (item: ServiceItem) =>
  item.pricing_type === 'gt_block_rate' ||
  item.pricing_type === 'fixed_plus_gt_min' ||
  item.pricing_type === 'tiered_gt_flat' ||
  item.pricing_type === 'tiered_gt_hourly'

const readMultiplierPct = (cfg?: FormulaConfig | null): string => {
  if (!cfg || cfg.multiplier_pct === undefined || cfg.multiplier_pct === null || cfg.multiplier_pct === '') {
    return '100'
  }
  return String(cfg.multiplier_pct)
}

function buildFormulaPreview(item: ServiceItem): string | null {
  const cfg = item.formula_config ?? {}
  const mult = readMultiplierPct(cfg)
  switch (item.pricing_type) {
    case 'gt_block_rate':
      return `${String(cfg.period_days ?? 10)}d block × GR (Gross Ton) × ${String(cfg.rate_per_gt ?? '—')} × ${mult}%`
    case 'fixed_plus_gt_min':
      return `Fixed ${String(cfg.fixed_fee ?? '—')} + GR (Gross Ton) × ${String(cfg.var_rate ?? '—')} × ${mult}% (min ${String(cfg.min_per_trip ?? '—')})`
    case 'tiered_gt_hourly':
      return `8-Tier GR (Gross Ton) × ${mult}% (min ${String(cfg.min_hours_per_way ?? '2.17')}h/way)`
    case 'tiered_gt_flat':
      return `${Array.isArray(cfg.tiers) ? cfg.tiers.length : 3} GR (Gross Ton) tiers × ${mult}%`
    case 'cost_plus_percent':
      return item.default_fee_pct ? `Cost + ${item.default_fee_pct}% handling` : 'Cost + handling fee %'
    default:
      return null
  }
}

// ============================================================================
// 2. DEFINISI TIPE PROPS & DATA SIMPUL CANVAS (TYPES)
// ============================================================================

export interface TariffCanvasViewProps {
  items: ServiceItem[]
  canManage: boolean
  canSeeFee: boolean
  onAddItem: (section: QuotationSection) => void
  onEditItem: (item: ServiceItem) => void
  onOpenPrices: (item: ServiceItem) => void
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
  items: ServiceItem[]
  selectedItemId: string | null
  canManage: boolean
  canSeeFee: boolean
  savingItemId: string | null
  onSelectItem: (item: ServiceItem) => void
  onAddItem: (section: QuotationSection) => void
  onOpenPrices: (item: ServiceItem) => void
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
// 3. KOMPONEN SIMPUL REACT FLOW KUSTOM (CUSTOM CANVAS NODES)
// ============================================================================

/**
 * Simpul akar General Quotation PT. AST dengan ringkasan 3 bagian dan unduh PDF.
 */
function RootQuotationNode({ data }: NodeProps<Node<RootNodeData, 'rootNode'>>) {
  const { t } = useTranslation()
  return (
    <div className="w-[340px] rounded-2xl border-2 border-primary/80 bg-card text-card-foreground shadow-md">
      <div className="p-4 space-y-3">
        <div className="flex items-start gap-3">
          <img
            src="/images/ast-logo.png"
            alt="PT. AST"
            className="h-9 w-9 shrink-0 rounded-lg border border-border object-contain bg-background p-1"
          />
          <div className="min-w-0 flex-1">
            <div className="font-bold text-sm tracking-tight">{t('reference.catalog.rootTitle')}</div>
            <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
              {t('reference.catalog.rootSubtitle')}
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
            {data.totalItems} items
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

/**
 * Simpul satu bagian Quotation (`I`, `II`, `III`) berisi daftar baris tarif interaktif.
 */
function SectionTariffNode({ data }: NodeProps<Node<SectionNodeData, 'sectionNode'>>) {
  const { t } = useTranslation()
  return (
    <div className="w-[380px] rounded-2xl border border-border bg-card text-card-foreground shadow-sm overflow-hidden">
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
          <span className="text-xs font-semibold truncate">
            {t(`reference.catalog.sectionsShort.${data.section}`)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {data.items.length}
          </span>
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

      <div className="nodrag nowheel max-h-[380px] overflow-y-auto divide-y divide-border/60 p-2 space-y-1">
        {data.items.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            {t('reference.catalog.noItems')}
          </div>
        ) : (
          data.items.map((item) => {
            const selected = item.id === data.selectedItemId
            const formulaPreview = buildFormulaPreview(item)
            const mult = readMultiplierPct(item.formula_config)
            const showMultPill = isFormulaItem(item)

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => data.onSelectItem(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    data.onSelectItem(item)
                  }
                }}
                className={`rounded-xl border p-2.5 transition-colors cursor-pointer ${
                  selected
                    ? 'border-foreground bg-accent/70 ring-1 ring-foreground/20'
                    : 'border-transparent hover:border-border hover:bg-muted/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[11px] font-semibold text-foreground">
                        {item.code}
                      </span>
                      {!item.is_active && (
                        <Badge variant="outline" className="text-[10px] py-0">
                          {t('common.inactive')}
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs font-medium leading-snug mt-0.5 break-words">
                      {item.name}
                    </div>
                  </div>

                  {item.pricing_type !== 'ad_hoc' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={t('reference.catalog.pricesOf', { code: item.code })}
                      className="h-6 rounded-full px-2 text-[10px] tabular-nums shrink-0"
                      onClick={(e) => {
                        e.stopPropagation()
                        data.onOpenPrices(item)
                      }}
                    >
                      {item.prices_count} {t('reference.catalog.prices').toLowerCase()}
                    </Button>
                  )}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px] font-normal py-0">
                    {t(`reference.catalog.pricingType.${item.pricing_type}`)}
                  </Badge>
                  {showMultPill && (
                    <button
                      type="button"
                      disabled={!data.canManage || data.savingItemId === item.id}
                      onClick={(e) => {
                        e.stopPropagation()
                        const nextPct = mult === '100' ? '50' : '100'
                        data.onQuickMultiplier(item, nextPct)
                      }}
                      title={
                        data.canManage
                          ? 'Toggle 100% / 50% multiplier'
                          : `${mult}% multiplier`
                      }
                      className="inline-flex items-center gap-0.5 rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[10px] font-semibold hover:bg-accent disabled:opacity-60"
                    >
                      <Percent className="size-2.5" />
                      {mult}%
                    </button>
                  )}
                  {data.canSeeFee &&
                    item.pricing_type === 'cost_plus_percent' &&
                    item.default_fee_pct && (
                      <span className="font-mono text-[10px] text-muted-foreground">
                        +{item.default_fee_pct}%
                      </span>
                    )}
                </div>

                {formulaPreview && (
                  <div className="mt-1 font-mono text-[10px] text-muted-foreground leading-snug break-words">
                    {formulaPreview}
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

/**
 * Simpul tabel 8 tingkat tarif Escort / Assist Tug BP Batam (`GR (Gross Ton)`).
 */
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
      className={`w-[540px] rounded-2xl border bg-card text-card-foreground shadow-sm overflow-hidden cursor-pointer ${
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
            <div className="text-xs font-semibold">{t('reference.catalog.escortNodeTitle')}</div>
            <div className="text-[11px] text-muted-foreground">
              {t('reference.catalog.escortNodeSubtitle')}
            </div>
          </div>
        </div>
        {data.escortItem && (
          <Badge variant="outline" className="font-mono text-[10px]">
            × {readMultiplierPct(data.escortItem.formula_config)}%
          </Badge>
        )}
      </div>

      <div className="nodrag p-3 overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-b border-border/70 text-muted-foreground">
              <th className="py-1 text-left font-medium">{t('reference.catalog.tierRange')}</th>
              <th className="py-1 text-right font-medium">
                {t('reference.catalog.foreignTariff')}
              </th>
              <th className="py-1 text-right font-medium">
                {t('reference.catalog.domesticTariff')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50 font-mono tabular-nums">
            {BP_BATAM_ESCORT_TIERS.map((tier) => (
              <tr key={tier.label}>
                <td className="py-1 pr-2 font-sans font-medium">{tier.label}</td>
                <td className="py-1 text-right">
                  {Number(tier.foreignFixed).toLocaleString()} + {tier.foreignVar}/GR
                </td>
                <td className="py-1 text-right">
                  {Number(tier.domesticFixed).toLocaleString()} + {tier.domesticVar}/GR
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
// 4. KOMPONEN INSPEKTOR TARIF (INSPECTOR FORM PANEL)
// ============================================================================

/**
 * Form Inspektor Tarif untuk mengubah nama, unit, `multiplier_pct`, dan parameter `formula_config`.
 */
function TariffInspectorContent({
  item,
  canManage,
  canSeeFee,
  onEditItem,
  onOpenPrices,
  onClose,
}: {
  item: ServiceItem
  canManage: boolean
  canSeeFee: boolean
  onEditItem: (item: ServiceItem) => void
  onOpenPrices: (item: ServiceItem) => void
  onClose?: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const cfg = item.formula_config ?? {}

  const [name, setName] = useState(item.name)
  const [unit, setUnit] = useState(item.unit ?? '')
  const [multiplierPct, setMultiplierPct] = useState(readMultiplierPct(cfg))
  const [ratePerGt, setRatePerGt] = useState(
    cfg.rate_per_gt != null ? String(cfg.rate_per_gt) : '',
  )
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

  const save = useMutation({
    mutationFn: () => {
      const nextConfig: FormulaConfig = { ...(item.formula_config ?? {}) }
      if (multiplierPct.trim() !== '') {
        nextConfig.multiplier_pct = multiplierPct.trim()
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
      }

      const payload: Record<string, unknown> = {
        name: name.trim() || item.name,
        unit: unit.trim() === '' ? null : unit.trim(),
        formulaConfig: Object.keys(nextConfig).length > 0 ? nextConfig : null,
      }

      if (
        item.pricing_type === 'cost_plus_percent' &&
        (canSeeFee || defaultFeePct.trim() !== '')
      ) {
        payload.defaultFeePct = defaultFeePct.trim() === '' ? null : defaultFeePct.trim()
      }

      return api.put(`/service-items/${item.id}`, payload)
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

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="default" className="font-mono text-[11px]">
              {section}
            </Badge>
            <span className="font-mono text-xs font-semibold">{item.code}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {t(`reference.catalog.pricingType.${item.pricing_type}`)}
          </p>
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

      <form
        className="space-y-3.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (canManage) save.mutate()
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="insp-name" className="text-xs">
            {t('common.name')}
          </Label>
          <Input
            id="insp-name"
            disabled={!canManage}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="insp-unit" className="text-xs">
              {t('reference.catalog.unit')}
            </Label>
            <Input
              id="insp-unit"
              disabled={!canManage}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>

          {showFormulaFields && (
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
          )}
        </div>

        {showFormulaFields && canManage && (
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

        {item.pricing_type === 'gt_block_rate' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="insp-rate-gt" className="text-xs">
                {t('reference.catalog.ratePerGtLabel')}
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
                {t('reference.catalog.periodDaysLabel')}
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
                  {t('reference.catalog.fixedRateLabel')}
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
                  {t('reference.catalog.varRateLabel')}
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
                {t('reference.catalog.minChargeLabel')}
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
          <div className="grid gap-1.5">
            <Label htmlFor="insp-min-hours" className="text-xs">
              {t('reference.catalog.minHoursLabel')}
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
        )}

        {item.pricing_type === 'cost_plus_percent' && canSeeFee && (
          <div className="grid gap-1.5">
            <Label htmlFor="insp-fee" className="text-xs">
              {t('reference.catalog.defaultFee')}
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

        {canManage && (
          <Button
            type="submit"
            size="sm"
            className="w-full rounded-full gap-1.5"
            disabled={save.isPending}
          >
            <Save className="size-3.5" />
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        )}
      </form>

      <div className="border-t border-border/70 pt-3 flex flex-col gap-2">
        {item.pricing_type !== 'ad_hoc' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full rounded-full justify-between text-xs"
            onClick={() => onOpenPrices(item)}
          >
            <span>
              {t('reference.catalog.manageDatedPrices')} ({item.prices_count})
            </span>
            <ExternalLink className="size-3.5" />
          </Button>
        )}
        {canManage && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full rounded-full justify-between text-xs"
            onClick={() => onEditItem(item)}
          >
            <span>{t('reference.catalog.editItem')}</span>
            <Pencil className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  )
}

// ============================================================================
// 5. KOMPONEN UTAMA KANVAS TARIF (MAIN CANVAS COMPONENT)
// ============================================================================

/**
 * Tampilan Infinite Canvas `@xyflow/react` + Inspektor Tarif (dengan fallback mobile).
 */
export default function TariffCanvasView({
  items,
  canManage,
  canSeeFee,
  onAddItem,
  onEditItem,
  onOpenPrices,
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

  // Simpan callback induk dalam ref agar `computedNodes` tidak berputar ulang tiap render parent.
  const callbacksRef = useRef({ onAddItem, onOpenPrices, onDownloadQuotation })
  useEffect(() => {
    callbacksRef.current = { onAddItem, onOpenPrices, onDownloadQuotation }
  }, [onAddItem, onOpenPrices, onDownloadQuotation])

  const handleAddFromNode = useCallback((section: QuotationSection) => {
    callbacksRef.current.onAddItem(section)
  }, [])

  const handleOpenPricesFromNode = useCallback((item: ServiceItem) => {
    callbacksRef.current.onOpenPrices(item)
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

  const escortItem = useMemo(
    () =>
      items.find(
        (i) => i.code === 'ESCORT-TUG' || i.pricing_type === 'tiered_gt_hourly',
      ) ?? null,
    [items],
  )

  // [Tahap 1] Mutasi inline pengali persentase langsung dari chip baris di node kanvas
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
    if (escortItem) {
      setSelectedItemId(escortItem.id)
    }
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

  // [Tahap 2] Bangun graph nodes & edges untuk @xyflow/react dan sinkronkan tanpa menghapus `measured`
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
          items: grouped[sec],
          selectedItemId,
          canManage,
          canSeeFee,
          savingItemId,
          onSelectItem: handleSelectItem,
          onAddItem: handleAddFromNode,
          onOpenPrices: handleOpenPricesFromNode,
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
      canSeeFee,
      escortItem,
      grouped,
      handleAddFromNode,
      handleDownloadFromNode,
      handleOpenPricesFromNode,
      handleQuickMultiplier,
      handleSelectEscort,
      handleSelectItem,
      items.length,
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
        label: 'ESCORT-TUG · 8-Tier GR',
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
        // Pertahankan `measured` & posisi drag milik React Flow agar node dan edge tetap terlihat.
        return {
          ...existing,
          type: next.type,
          data: next.data,
        } as TariffNode
      })
    })
  }, [computedNodes, setNodes])

  // --- A. Tampilan Fallback Mobile (<768px) ---
  if (isMobile) {
    return (
      <div className="space-y-4" data-testid="tariff-canvas-mobile">
        <div className="rounded-2xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
          <Sparkles className="size-4 shrink-0" />
          <span>{t('reference.catalog.mobileCanvasNotice')}</span>
        </div>

        {QUOTATION_SECTIONS.map((sec) => (
          <Card key={sec} className="rounded-2xl shadow-2xs">
            <CardHeader className="border-b border-border/70 bg-muted/30 py-3 px-4 flex flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Badge variant="default" className="font-mono text-xs shrink-0">
                  {sec}
                </Badge>
                <CardTitle className="text-sm font-semibold truncate">
                  {t(`reference.catalog.sections.${sec}`)}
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
            <CardContent className="divide-y divide-border/70 p-2">
              {grouped[sec].length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {t('reference.catalog.noItems')}
                </p>
              ) : (
                grouped[sec].map((item) => {
                  const formula = buildFormulaPreview(item)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItemId(item.id)}
                      className="w-full text-left rounded-xl p-2.5 hover:bg-muted/40 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold">{item.code}</span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {item.prices_count} {t('reference.catalog.prices').toLowerCase()}
                        </span>
                      </div>
                      <div className="text-sm font-medium">{item.name}</div>
                      {formula && (
                        <div className="font-mono text-[11px] text-muted-foreground break-words">
                          {formula}
                        </div>
                      )}
                    </button>
                  )
                })
              )}
            </CardContent>
          </Card>
        ))}

        {/* Jadwal Escort Tug 8-Tier BP Batam pada Mobile */}
        <Card className="rounded-2xl shadow-2xs">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Anchor className="size-4" />
              {t('reference.catalog.escortNodeTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {BP_BATAM_ESCORT_TIERS.map((tier) => (
              <div
                key={tier.label}
                className="flex items-center justify-between gap-2 border-b border-border/50 pb-1.5 last:border-0"
              >
                <span className="font-medium">{tier.label}</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums text-right">
                  {Number(tier.foreignFixed).toLocaleString()} /{' '}
                  {Number(tier.domesticFixed).toLocaleString()}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Modal Inspektor Tarif untuk Mobile */}
        <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItemId(null)}>
          <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t('reference.catalog.inspectorTitle')}</DialogTitle>
              <DialogDescription>
                {selectedItem ? `${selectedItem.code} · ${selectedItem.name}` : ''}
              </DialogDescription>
            </DialogHeader>
            {selectedItem && (
              <TariffInspectorContent
                key={`${selectedItem.id}-${readMultiplierPct(selectedItem.formula_config)}`}
                item={selectedItem}
                canManage={canManage}
                canSeeFee={canSeeFee}
                onEditItem={onEditItem}
                onOpenPrices={onOpenPrices}
              />
            )}
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  // --- B. Tampilan Desktop Infinite Canvas + Right Inspector Drawer ---
  return (
    <div className="space-y-3" data-testid="tariff-canvas-view">
      {/* Bar Petunjuk & Aksi Cepat Kanvas */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs shadow-2xs">
        <span className="text-muted-foreground">{t('reference.catalog.canvasRightClickHint')}</span>
        <div className="flex items-center gap-2">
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
      </div>

      {/* Area Kanvas Utama & Laci Inspektor Samping */}
      <div className="relative flex gap-4">
        <div
          ref={containerRef}
          className="ast-flow-canvas relative h-[72vh] min-h-[600px] flex-1 overflow-hidden rounded-2xl border border-border bg-background shadow-2xs"
        >
          <ReactFlow<TariffNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            fitView
            fitViewOptions={{ padding: 0.14 }}
            minZoom={0.35}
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

          {/* Menu Konteks Klik-Kanan Tambah Item ke Bagian I / II / III */}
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
                    <span className="truncate">
                      {t(`reference.catalog.sectionsShort.${sec}`)}
                    </span>
                  </button>
                ))
              ) : (
                <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  {t('reference.catalog.inspectorTitle')}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Laci Inspektor Tarif Sisi Kanan */}
        <aside className="w-80 shrink-0 rounded-2xl border border-border bg-card p-4 shadow-2xs self-start sticky top-4">
          <div className="mb-3 flex items-center gap-2 border-b border-border/70 pb-2.5">
            <SlidersHorizontal className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">{t('reference.catalog.inspectorTitle')}</h2>
          </div>

          {selectedItem ? (
            <TariffInspectorContent
              key={`${selectedItem.id}-${readMultiplierPct(selectedItem.formula_config)}`}
              item={selectedItem}
              canManage={canManage}
              canSeeFee={canSeeFee}
              onEditItem={onEditItem}
              onOpenPrices={onOpenPrices}
              onClose={() => setSelectedItemId(null)}
            />
          ) : (
            <p className="py-8 text-center text-xs leading-relaxed text-muted-foreground">
              {t('reference.catalog.inspectorEmpty')}
            </p>
          )}
        </aside>
      </div>
    </div>
  )
}
