/**
 * ============================================================================
 * @file CatalogPage.tsx
 * @description Halaman Master Daftar Tarif PT. Awak Samudera Transportasi
 *              (patokan USD sesuai General Quotation PDF):
 *              - Default menggunakan Tampilan Kanvas (`TariffCanvasView`) dengan
 *                papan perhitungan & edit tarif langsung di samping kanvas.
 *              - Tampilan Daftar satu halaman menampilkan seluruh item Bagian I–III
 *                lengkap dengan sub-item di bawah induknya, rumus "berapa × berapa",
 *                serta editor harga USD & rumus inline saat item diklik (tanpa
 *                modal tabel, tanpa Diskon, tanpa Valid From, tanpa Kode/Satuan/Kategori).
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Calculator,
  ChevronDown,
  ChevronRight,
  Download,
  LayoutGrid,
  List,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react'
import { api } from '@/api/client'
import { downloadFile } from '@/lib/download'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type {
  FormulaConfig,
  InvoiceLineCategory,
  QuotationSection,
  ServiceItem,
  ServicePricingType,
} from '@/types'
import PageHeader from '@/components/PageHeader'
import TariffCanvasView from './TariffCanvasView'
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
  type TariffSubEntry,
  type VtsTierRow,
} from './tariffStructure'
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
import { QueryError } from '@/components/ui/query-error'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// ============================================================================
// 1. DEFINISI TIPE DATA & HELPER (TYPES & HELPERS)
// ============================================================================

const PRICING_TYPES: ServicePricingType[] = [
  'fixed_unit',
  'fixed_plus_gt_min',
  'gt_block_rate',
  'tiered_gt_hourly',
  'tiered_gt_flat',
  'custom_formula',
  'cost_plus_percent',
  'ad_hoc',
]

type CreateForm = {
  quotationSection: QuotationSection
  name: string
  pricingType: ServicePricingType
  unitPriceUsd: string
  defaultFeePct: string
  customExpression: string
}

const emptyCreateForm: CreateForm = {
  quotationSection: 'I',
  name: '',
  pricingType: 'fixed_unit',
  unitPriceUsd: '',
  defaultFeePct: '15',
  customExpression: '',
}

function generateInternalCode(name: string): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `${slug || 'TARIFF'}-${suffix}`
}

function resolveDefaultCategoryId(
  section: QuotationSection,
  categories: InvoiceLineCategory[],
): string {
  const preferred =
    section === 'II'
      ? ['Immigration', 'Visa', 'Crew Transportation']
      : section === 'III'
        ? ['Optional / By Request Permits']
        : ['Agency Fee', 'Port Dues/Labuh']
  for (const name of preferred) {
    const found = categories.find((c) => c.name.toLowerCase() === name.toLowerCase())
    if (found) return found.id
  }
  return categories[0]?.id ?? ''
}

// ============================================================================
// 2. PANEL EXPAND INLINE UNTUK TAMPILAN LIST (INLINE FORMULA & USD EDITOR)
// ============================================================================

function InlineListItemDetail({
  item,
  canManage,
  canSeeFee,
  onDelete,
}: {
  item: ServiceItem
  canManage: boolean
  canSeeFee: boolean
  onDelete: (item: ServiceItem) => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const cfg = item.formula_config ?? {}
  const usdRow = getGeneralUsdPrice(item)

  const [unitPriceUsd, setUnitPriceUsd] = useState(usdRow?.unit_price ?? '')
  const [multiplierPct, setMultiplierPct] = useState(readMultiplierPct(cfg))
  const [ratePerGt, setRatePerGt] = useState(cfg.rate_per_gt != null ? String(cfg.rate_per_gt) : '')
  const [periodDays, setPeriodDays] = useState(cfg.period_days != null ? String(cfg.period_days) : '')
  const [fixedFee, setFixedFee] = useState(cfg.fixed_fee != null ? String(cfg.fixed_fee) : '')
  const [varRate, setVarRate] = useState(cfg.var_rate != null ? String(cfg.var_rate) : '')
  const [minPerTrip, setMinPerTrip] = useState(cfg.min_per_trip != null ? String(cfg.min_per_trip) : '')
  const [minHours, setMinHours] = useState(
    cfg.min_hours_per_way != null ? String(cfg.min_hours_per_way) : '',
  )
  const [feePct, setFeePct] = useState(item.default_fee_pct ?? '')
  const [vtsTiers, setVtsTiers] = useState<VtsTierRow[]>(() => getEffectiveVtsTiers(item))
  const [escortTiers, setEscortTiers] = useState<EscortTierRow[]>(() =>
    getEffectiveEscortTiers(item),
  )
  const [customExpr, setCustomExpr] = useState(
    typeof cfg.expression === 'string' ? cfg.expression : '',
  )
  const [simGt, setSimGt] = useState('2000')
  const [simDays, setSimDays] = useState(String(cfg.period_days ?? 10))
  const [simTrips, setSimTrips] = useState('2')
  const [simHours, setSimHours] = useState(String(cfg.min_hours_per_way ?? '2.17'))

  const save = useMutation({
    mutationFn: async () => {
      if (isFormulaItem(item)) {
        const nextConfig: FormulaConfig = { ...(item.formula_config ?? {}) }
        if (hasMultiplier(item)) {
          if (multiplierPct.trim() !== '') nextConfig.multiplier_pct = multiplierPct.trim()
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
          if (minHours.trim() !== '') nextConfig.min_hours_per_way = minHours.trim()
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
        await api.put(`/service-items/${item.id}`, { formulaConfig: nextConfig })
      } else if (item.pricing_type === 'cost_plus_percent' && canSeeFee) {
        await api.put(`/service-items/${item.id}`, {
          defaultFeePct: feePct.trim() === '' ? null : feePct.trim(),
        })
      } else if (item.pricing_type === 'fixed_unit' && unitPriceUsd.trim() !== '') {
        if (usdRow) {
          await api.put(`/service-item-prices/${usdRow.id}`, {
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
    minHours,
    expression: customExpr,
  })

  return (
    <div className="mt-2 rounded-xl border border-border bg-muted/30 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Calculator className="size-3.5 text-muted-foreground" />
          <span>Cara Hitung: {getPricingMethodLabel(item.pricing_type)}</span>
        </div>
        {canManage && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 rounded-full px-2.5 text-xs text-destructive hover:text-destructive gap-1"
            onClick={() => onDelete(item)}
          >
            <Trash2 className="size-3.5" />
            Hapus
          </Button>
        )}
      </div>

      {/* Simulasi Berapa × Berapa */}
      {isFormulaItem(item) && (
        <div className="rounded-lg border border-border/70 bg-background p-2.5 space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-28">
              <Label className="text-[10px] text-muted-foreground">Contoh GT</Label>
              <Input
                type="number"
                min={1}
                className="h-7 text-xs font-mono"
                value={simGt}
                onChange={(e) => setSimGt(e.target.value)}
              />
            </div>
            {(item.pricing_type === 'gt_block_rate' || item.pricing_type === 'custom_formula') && (
              <div className="w-24">
                <Label className="text-[10px] text-muted-foreground">Hari</Label>
                <Input
                  type="number"
                  min={1}
                  className="h-7 text-xs font-mono"
                  value={simDays}
                  onChange={(e) => setSimDays(e.target.value)}
                />
              </div>
            )}
            {(item.pricing_type === 'fixed_plus_gt_min' || item.pricing_type === 'custom_formula') && (
              <div className="w-24">
                <Label className="text-[10px] text-muted-foreground">Trip / Qty</Label>
                <Input
                  type="number"
                  min={1}
                  className="h-7 text-xs font-mono"
                  value={simTrips}
                  onChange={(e) => setSimTrips(e.target.value)}
                />
              </div>
            )}
            {(item.pricing_type === 'tiered_gt_hourly' || item.pricing_type === 'custom_formula') && (
              <div className="w-24">
                <Label className="text-[10px] text-muted-foreground">Jam</Label>
                <Input
                  type="number"
                  step="0.01"
                  min={0.5}
                  className="h-7 text-xs font-mono"
                  value={simHours}
                  onChange={(e) => setSimHours(e.target.value)}
                />
              </div>
            )}
          </div>
          {simulation && (
            <div className="space-y-0.5 pt-1 border-t border-border/50">
              {simulation.steps.map((s, idx) => (
                <div key={idx} className="font-mono text-[11px] text-muted-foreground">
                  {s}
                </div>
              ))}
              <div className="font-mono text-xs font-bold text-foreground pt-0.5">
                Hasil: {simulation.totalLabel}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Editor inline langsung (tanpa Diskon & tanpa Valid From) */}
      {canManage && item.pricing_type !== 'ad_hoc' && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          {item.pricing_type === 'fixed_unit' && (
            <div className="w-40">
              <Label className="text-[11px]">Harga Patokan (USD)</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                className="h-8 text-xs font-mono bg-background"
                value={unitPriceUsd}
                onChange={(e) => setUnitPriceUsd(e.target.value)}
              />
            </div>
          )}

          {item.pricing_type === 'cost_plus_percent' && canSeeFee && (
            <div className="w-36">
              <Label className="text-[11px]">Handling Fee (%)</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                className="h-8 text-xs font-mono bg-background"
                value={feePct}
                onChange={(e) => setFeePct(e.target.value)}
              />
            </div>
          )}

          {hasMultiplier(item) && (
            <div className="w-24">
              <Label className="text-[11px]">Pengali (%)</Label>
              <Input
                type="number"
                step="0.01"
                className="h-8 text-xs font-mono bg-background"
                value={multiplierPct}
                onChange={(e) => setMultiplierPct(e.target.value)}
              />
            </div>
          )}

          {item.pricing_type === 'fixed_plus_gt_min' && (
            <>
              <div className="w-28">
                <Label className="text-[11px]">Tetap (USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="h-8 text-xs font-mono bg-background"
                  value={fixedFee}
                  onChange={(e) => setFixedFee(e.target.value)}
                />
              </div>
              <div className="w-28">
                <Label className="text-[11px]">Var / GT (USD)</Label>
                <Input
                  type="number"
                  step="0.001"
                  className="h-8 text-xs font-mono bg-background"
                  value={varRate}
                  onChange={(e) => setVarRate(e.target.value)}
                />
              </div>
              <div className="w-28">
                <Label className="text-[11px]">Min / Trip</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="h-8 text-xs font-mono bg-background"
                  value={minPerTrip}
                  onChange={(e) => setMinPerTrip(e.target.value)}
                />
              </div>
            </>
          )}

          {item.pricing_type === 'gt_block_rate' && (
            <>
              <div className="w-28">
                <Label className="text-[11px]">Tarif / GT</Label>
                <Input
                  type="number"
                  step="0.001"
                  className="h-8 text-xs font-mono bg-background"
                  value={ratePerGt}
                  onChange={(e) => setRatePerGt(e.target.value)}
                />
              </div>
              <div className="w-24">
                <Label className="text-[11px]">Blok Hari</Label>
                <Input
                  type="number"
                  min={1}
                  className="h-8 text-xs font-mono bg-background"
                  value={periodDays}
                  onChange={(e) => setPeriodDays(e.target.value)}
                />
              </div>
            </>
          )}

          {item.pricing_type === 'tiered_gt_hourly' && (
            <div className="w-full space-y-2">
              <div className="w-28">
                <Label className="text-[11px]">Min Jam/Arah</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="h-8 text-xs font-mono bg-background"
                  value={minHours}
                  onChange={(e) => setMinHours(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {escortTiers.map((tier, idx) => (
                  <div
                    key={tier.label}
                    className="rounded-lg border border-border/70 bg-background p-2 space-y-1"
                  >
                    <div className="text-[11px] font-semibold">{tier.label} GT</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <span className="text-[10px] text-muted-foreground">Asing Tetap</span>
                        <Input
                          type="number"
                          className="h-7 text-[11px] font-mono"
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
                        <span className="text-[10px] text-muted-foreground">Asing Var/GT</span>
                        <Input
                          type="number"
                          className="h-7 text-[11px] font-mono"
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
                        <span className="text-[10px] text-muted-foreground">Domestik Tetap</span>
                        <Input
                          type="number"
                          className="h-7 text-[11px] font-mono"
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
                        <span className="text-[10px] text-muted-foreground">Domestik Var/GT</span>
                        <Input
                          type="number"
                          className="h-7 text-[11px] font-mono"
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
          )}

          {item.pricing_type === 'tiered_gt_flat' && (
            <div className="flex flex-wrap gap-2">
              {vtsTiers.map((tier, idx) => (
                <div key={tier.label} className="w-36">
                  <Label className="text-[11px]">
                    Schedule {['I', 'II', 'III'][idx] ?? idx + 1} (USD)
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    className="h-8 text-xs font-mono bg-background"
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
              ))}
            </div>
          )}

          {item.pricing_type === 'custom_formula' && (
            <div className="w-full space-y-1.5">
              <Label className="text-[11px]">Ekspresi Rumus Bebas (USD)</Label>
              <Input
                className="h-8 text-xs font-mono bg-background"
                placeholder="Contoh: (GT * 0.05) + 150"
                value={customExpr}
                onChange={(e) => setCustomExpr(e.target.value)}
              />
              <div className="flex flex-wrap gap-1">
                {CUSTOM_FORMULA_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    title={v.desc}
                    onClick={() =>
                      setCustomExpr((prev) => (prev ? `${prev} ${v.token}` : v.token))
                    }
                    className="rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[10px] hover:bg-accent"
                  >
                    + {v.token}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Button
            type="submit"
            size="sm"
            className="h-8 rounded-full px-3.5 text-xs gap-1"
            disabled={save.isPending}
          >
            <Save className="size-3.5" />
            {save.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </form>
      )}
    </div>
  )
}

function ListSubEntries({
  entries,
  expandedId,
  onToggleExpand,
  canManage,
  canSeeFee,
  onDelete,
}: {
  entries: TariffSubEntry[]
  expandedId: string | null
  onToggleExpand: (id: string) => void
  canManage: boolean
  canSeeFee: boolean
  onDelete: (item: ServiceItem) => void
}) {
  return (
    <div className="mt-2 ml-4 space-y-1.5 border-l border-border/70 pl-3">
      {entries.map((sub) => {
        if (sub.children && sub.children.length > 0) {
          return (
            <div key={sub.key} className="space-y-1">
              <div className="text-sm font-medium text-foreground">
                {sub.prefix && <span className="mr-1.5 text-muted-foreground">{sub.prefix}</span>}
                {sub.label}
              </div>
              <ListSubEntries
                entries={sub.children}
                expandedId={expandedId}
                onToggleExpand={onToggleExpand}
                canManage={canManage}
                canSeeFee={canSeeFee}
                onDelete={onDelete}
              />
            </div>
          )
        }
        if (!sub.item) return null
        const item = sub.item
        const isOpen = expandedId === item.id
        const formulaLines = getFormulaLines(item)
        const rateText = getPrimaryRateLabel(item, sub.rateLabelOverride)

        return (
          <div key={sub.key} className="space-y-1">
            <button
              type="button"
              onClick={() => onToggleExpand(item.id)}
              className="w-full flex items-start justify-between gap-4 rounded-lg px-2 py-1 text-left hover:bg-muted/50 transition-colors"
            >
              <div className="min-w-0 flex-1 flex items-baseline gap-1.5 text-sm text-foreground">
                {isOpen ? (
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground translate-y-0.5" />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground translate-y-0.5" />
                )}
                {sub.prefix && <span className="text-muted-foreground shrink-0">{sub.prefix}</span>}
                <span>{sub.label}</span>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0">
                {rateText}
              </span>
            </button>

            {formulaLines.length > 0 && (
              <div className="ml-6 rounded-lg bg-muted/50 px-3 py-1.5 space-y-0.5 border border-border/50">
                {formulaLines.map((line, idx) => (
                  <div key={idx} className="font-mono text-xs text-foreground/85">
                    {line}
                  </div>
                ))}
              </div>
            )}

            {sub.note && (
              <p className="ml-6 text-xs italic text-muted-foreground leading-relaxed">
                {sub.note}
              </p>
            )}

            {isOpen && (
              <div className="ml-6">
                <InlineListItemDetail
                  item={item}
                  canManage={canManage}
                  canSeeFee={canSeeFee}
                  onDelete={onDelete}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

export default function CatalogPage() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()
  const canManage = useCan('catalog.manage')
  const canSeeFee = useCan('costs.view')

  const viewMode: 'canvas' | 'list' = searchParams.get('view') === 'list' ? 'list' : 'canvas'
  const setViewMode = (mode: 'canvas' | 'list') => {
    const next = new URLSearchParams(searchParams)
    if (mode === 'list') {
      next.set('view', 'list')
    } else {
      next.delete('view')
    }
    setSearchParams(next, { replace: true })
  }

  const [sectionFilter, setSectionFilter] = useState<'all' | QuotationSection>('all')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState<CreateForm>(emptyCreateForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<ServiceItem | null>(null)
  const [quotationBusy, setQuotationBusy] = useState(false)
  const dirty = useDirty(createOpen, form)

  const downloadQuotation = async () => {
    setQuotationBusy(true)
    try {
      await downloadFile('/quotation/pdf', 'AST-General-Quotation.pdf')
    } catch {
      toast.error(t('reference.catalog.quotationFailed'))
    } finally {
      setQuotationBusy(false)
    }
  }

  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['service-items', { search: debouncedSearch, includePrices: true }],
    queryFn: async () =>
      (
        await api.get<{ data: ServiceItem[] }>('/service-items', {
          params: {
            search: debouncedSearch || undefined,
            includePrices: 1,
          },
        })
      ).data.data,
    placeholderData: keepPreviousData,
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['invoice-line-categories'],
    queryFn: async () =>
      (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data.data,
  })

  const groupedBySection = useMemo(() => {
    const map: Record<QuotationSection, ServiceItem[]> = { I: [], II: [], III: [] }
    for (const item of rows) {
      const sec: QuotationSection =
        item.quotation_section === 'II' || item.quotation_section === 'III'
          ? item.quotation_section
          : 'I'
      map[sec].push(item)
    }
    return map
  }, [rows])

  const pdfGroupsBySection = useMemo(
    () => ({
      I: buildPdfSectionGroups('I', groupedBySection.I),
      II: buildPdfSectionGroups('II', groupedBySection.II),
      III: buildPdfSectionGroups('III', groupedBySection.III),
    }),
    [groupedBySection],
  )

  const visibleSections = useMemo(
    () =>
      sectionFilter === 'all'
        ? QUOTATION_SECTIONS.filter((sec) => groupedBySection[sec].length > 0)
        : [sectionFilter],
    [sectionFilter, groupedBySection],
  )

  const createItem = useMutation({
    mutationFn: async () => {
      const categoryId = resolveDefaultCategoryId(form.quotationSection, categories)
      const body: Record<string, unknown> = {
        categoryId,
        quotationSection: form.quotationSection,
        code: generateInternalCode(form.name),
        name: form.name.trim(),
        pricingType: form.pricingType,
        unit: null,
        isActive: true,
      }
      if (form.pricingType === 'cost_plus_percent') {
        body.defaultFeePct = form.defaultFeePct.trim() || '15'
      }
      if (form.pricingType === 'custom_formula' && form.customExpression.trim() !== '') {
        body.formulaConfig = { expression: form.customExpression.trim() }
      }
      const res = await api.post<{ data: ServiceItem }>('/service-items', body)
      const created = res.data.data

      // Jika Harga Tetap USD diisi, langsung simpan patokan harga USD tanpa Diskon & tanpa Valid From manual
      if (form.pricingType === 'fixed_unit' && form.unitPriceUsd.trim() !== '') {
        await api.post(`/service-items/${created.id}/prices`, {
          clientId: null,
          currency: 'USD',
          unitPrice: form.unitPriceUsd.trim(),
          discountPct: null,
          validFrom: '2025-01-01',
          validTo: null,
        })
      }
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setCreateOpen(false)
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const remove = useMutation({
    mutationFn: (item: ServiceItem) => api.delete(`/service-items/${item.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = (defaultSection?: QuotationSection) => {
    setForm({
      ...emptyCreateForm,
      quotationSection: defaultSection ?? (sectionFilter !== 'all' ? sectionFilter : 'I'),
    })
    setFieldErrors({})
    setCreateOpen(true)
  }

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id))
  }

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: t('reference.tariffMenuTitle') }]}
        title={t('reference.tariffMenuTitle')}
        subtitle="Master Patokan Tarif (USD) — General Quotation PT. Awak Samudera Transportasi"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-2xs"
              role="group"
              aria-label="Tariff Menu View Mode"
            >
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'canvas' ? 'default' : 'ghost'}
                className="h-7 rounded-full px-3 text-xs gap-1.5"
                onClick={() => setViewMode('canvas')}
                data-testid="tariff-view-canvas"
              >
                <LayoutGrid className="size-3.5" />
                {t('reference.catalog.canvasView')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'list' ? 'default' : 'ghost'}
                className="h-7 rounded-full px-3 text-xs gap-1.5"
                onClick={() => setViewMode('list')}
                data-testid="tariff-view-list"
              >
                <List className="size-3.5" />
                {t('reference.catalog.listView')}
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-4 gap-1.5"
              disabled={quotationBusy}
              onClick={() => void downloadQuotation()}
            >
              <Download className="size-4" />
              {quotationBusy ? t('invoices.downloading') : t('reference.catalog.downloadQuotation')}
            </Button>

            {canManage && (
              <Button
                size="sm"
                className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
                onClick={() => openCreate()}
              >
                <Plus className="size-4" />
                {t('reference.catalog.addItem')}
              </Button>
            )}
          </div>
        }
      />

      {isError ? (
        <QueryError onRetry={() => void refetch()} />
      ) : viewMode === 'canvas' ? (
        <TariffCanvasView
          items={rows}
          canManage={canManage}
          canSeeFee={canSeeFee}
          onAddItem={(sec) => openCreate(sec)}
          onDeleteItem={setDeleteTarget}
          onDownloadQuotation={() => void downloadQuotation()}
          quotationBusy={quotationBusy}
        />
      ) : (
        /* Tampilan Daftar Satu Halaman dengan Rincian Rumus & Edit Inline (tanpa tabel kaku) */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={sectionFilter === 'all' ? 'default' : 'outline'}
                className="h-8 rounded-full px-3.5 text-xs"
                onClick={() => setSectionFilter('all')}
              >
                {t('reference.catalog.allSections')} ({rows.length})
              </Button>
              {QUOTATION_SECTIONS.map((sec) => (
                <Button
                  key={sec}
                  type="button"
                  size="sm"
                  variant={sectionFilter === sec ? 'default' : 'outline'}
                  className="h-8 rounded-full px-3.5 text-xs"
                  onClick={() => setSectionFilter(sec)}
                >
                  {t(`reference.catalog.sectionsShort.${sec}`)} ({groupedBySection[sec].length})
                </Button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                className="pl-9 rounded-full h-9"
                placeholder={t('common.search')}
                aria-label={t('common.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {isLoading ? (
            <div className="rounded-2xl border border-border bg-card py-12 text-center text-sm text-muted-foreground">
              {t('common.loading')}
            </div>
          ) : visibleSections.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card py-12 text-center text-sm text-muted-foreground">
              {t('reference.catalog.noItems')}
            </div>
          ) : (
            <div className="space-y-5">
              {visibleSections.map((sec) => (
                <Card key={sec} className="rounded-2xl shadow-2xs overflow-hidden">
                  <CardHeader className="border-b border-border/70 bg-muted/40 py-3 px-4 sm:px-5 flex flex-row items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Badge variant="default" className="font-mono text-xs shrink-0">
                        {sec}
                      </Badge>
                      <CardTitle className="text-sm font-semibold truncate">
                        {SECTION_TITLES[sec]}
                      </CardTitle>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                      {groupedBySection[sec].length} item
                    </span>
                  </CardHeader>

                  <CardContent className="p-0 divide-y divide-border/60">
                    {pdfGroupsBySection[sec].map((group) => {
                      if (group.subEntries && group.subEntries.length > 0) {
                        return (
                          <div key={group.key} className="px-4 sm:px-5 py-3">
                            <div className="text-sm font-semibold text-foreground">
                              <span className="mr-2">{group.number}</span>
                              {group.title}
                            </div>
                            <ListSubEntries
                              entries={group.subEntries}
                              expandedId={expandedId}
                              onToggleExpand={toggleExpand}
                              canManage={canManage}
                              canSeeFee={canSeeFee}
                              onDelete={setDeleteTarget}
                            />
                          </div>
                        )
                      }

                      if (!group.item) return null
                      const item = group.item
                      const isOpen = expandedId === item.id
                      const formulaLines = getFormulaLines(item)
                      const rateText = getPrimaryRateLabel(item, group.rateLabelOverride)

                      return (
                        <div key={group.key} className="px-4 sm:px-5 py-2.5 space-y-2">
                          <button
                            type="button"
                            onClick={() => toggleExpand(item.id)}
                            className="w-full flex items-start justify-between gap-4 rounded-lg px-2 py-1 text-left hover:bg-muted/50 transition-colors"
                          >
                            <div className="min-w-0 flex-1 flex items-baseline gap-1.5">
                              {isOpen ? (
                                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground translate-y-0.5" />
                              ) : (
                                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground translate-y-0.5" />
                              )}
                              <div>
                                <div className="text-sm font-medium text-foreground">
                                  <span className="font-semibold mr-2">{group.number}</span>
                                  {group.title}
                                </div>
                                {group.subtitle && (
                                  <div className="text-xs italic text-muted-foreground mt-0.5">
                                    {group.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>
                            <span className="font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0">
                              {rateText}
                            </span>
                          </button>

                          {formulaLines.length > 0 && (
                            <div className="ml-7 rounded-lg bg-muted/50 px-3 py-2 space-y-0.5 border border-border/50">
                              {formulaLines.map((line, idx) => (
                                <div key={idx} className="font-mono text-xs text-foreground/85">
                                  {line}
                                </div>
                              ))}
                            </div>
                          )}

                          {group.showEscortTable && (
                            <div className="ml-7 overflow-x-auto rounded-lg border border-border/70">
                              <div className="bg-muted/40 px-3 py-1.5 text-xs font-semibold border-b border-border/60">
                                Jasa Layanan Tarif Tunda Kapal di Perairan Wajib Pandu
                              </div>
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="border-b border-border/60 bg-muted/20 text-muted-foreground">
                                    <th className="py-1.5 px-3 text-left font-medium">
                                      Gross Tonage (GT)
                                    </th>
                                    <th className="py-1.5 px-3 text-right font-medium">
                                      Kapal Luar Negeri (Tetap + Var/GT)
                                    </th>
                                    <th className="py-1.5 px-3 text-right font-medium">
                                      Kapal Dalam Negeri (Tetap + Var/GT)
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50 font-mono tabular-nums">
                                  {getEffectiveEscortTiers(item).map((tier) => (
                                    <tr key={tier.label}>
                                      <td className="py-1.5 px-3 font-sans font-medium">
                                        {tier.label}
                                      </td>
                                      <td className="py-1.5 px-3 text-right">
                                        Rp {tier.foreign_fixed.toLocaleString('de-DE')} +{' '}
                                        {tier.foreign_var}/GT
                                      </td>
                                      <td className="py-1.5 px-3 text-right">
                                        Rp {tier.domestic_fixed.toLocaleString('de-DE')} +{' '}
                                        {tier.domestic_var}/GT
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {group.staticSubs && group.staticSubs.length > 0 && (
                            <div className="ml-7 space-y-1 border-l border-border/70 pl-3">
                              {group.staticSubs.map((s) => (
                                <div
                                  key={s.prefix + s.label}
                                  className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                                >
                                  <span>
                                    <span className="font-medium mr-1.5">{s.prefix}</span>
                                    {s.label}
                                  </span>
                                  <span className="font-mono italic">{s.rateText}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {group.note && (
                            <p className="ml-7 text-xs italic text-muted-foreground">
                              {group.note}
                            </p>
                          )}

                          {isOpen && (
                            <div className="ml-7">
                              <InlineListItemDetail
                                item={item}
                                canManage={canManage}
                                canSeeFee={canSeeFee}
                                onDelete={setDeleteTarget}
                              />
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Ringkas Tambah Item Tarif Baru (tanpa Kode, Satuan, Kategori, Diskon, Valid From) */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen} dirty={dirty}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('reference.catalog.addItem')}</DialogTitle>
            <DialogDescription>
              Tambahkan layanan baru ke Master Daftar Tarif (patokan USD).
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              createItem.mutate()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="item-section">Bagian Quotation *</Label>
              <Select
                value={form.quotationSection}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, quotationSection: v as QuotationSection }))
                }
              >
                <SelectTrigger id="item-section">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUOTATION_SECTIONS.map((sec) => (
                    <SelectItem key={sec} value={sec}>
                      {t(`reference.catalog.sectionsShort.${sec}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="item-name">Nama Layanan *</Label>
              <Input
                id="item-name"
                required
                maxLength={255}
                placeholder="Contoh: C13 VISA Processing"
                aria-invalid={!!fieldErrors.name}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <FieldError message={fieldErrors.name} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="item-pricing-type">Cara Hitung *</Label>
              <Select
                value={form.pricingType}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, pricingType: v as ServicePricingType }))
                }
              >
                <SelectTrigger id="item-pricing-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRICING_TYPES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {getPricingMethodLabel(p)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {form.pricingType === 'fixed_unit' && (
              <div className="grid gap-2">
                <Label htmlFor="item-price-usd">Harga Patokan (USD)</Label>
                <Input
                  id="item-price-usd"
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  placeholder="Contoh: 100.00"
                  className="font-mono"
                  value={form.unitPriceUsd}
                  onChange={(e) => setForm((f) => ({ ...f, unitPriceUsd: e.target.value }))}
                />
              </div>
            )}

            {form.pricingType === 'cost_plus_percent' && (
              <div className="grid gap-2">
                <Label htmlFor="item-default-fee">Handling Fee (%) *</Label>
                <Input
                  id="item-default-fee"
                  type="number"
                  required
                  min={0}
                  max={999.99}
                  step="0.01"
                  inputMode="decimal"
                  className="font-mono"
                  value={form.defaultFeePct}
                  onChange={(e) => setForm((f) => ({ ...f, defaultFeePct: e.target.value }))}
                />
              </div>
            )}

            {form.pricingType === 'custom_formula' && (
              <div className="grid gap-2">
                <Label htmlFor="item-custom-expr">Ekspresi Rumus Bebas (USD) *</Label>
                <Input
                  id="item-custom-expr"
                  required
                  placeholder="Contoh: (GT * 0.05) + 150"
                  className="font-mono text-xs"
                  value={form.customExpression}
                  onChange={(e) => setForm((f) => ({ ...f, customExpression: e.target.value }))}
                />
                <div className="flex flex-wrap gap-1">
                  {CUSTOM_FORMULA_VARIABLES.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      title={v.desc}
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          customExpression: f.customExpression
                            ? `${f.customExpression} ${v.token}`
                            : v.token,
                        }))
                      }
                      className="rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] hover:bg-accent"
                    >
                      + {v.token}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Mendukung <code>+ - * / ( )</code>, <code>ceil()</code>, <code>max()</code>, <code>min()</code>.
                </p>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setCreateOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                className="rounded-full"
                disabled={createItem.isPending || !form.name.trim()}
              >
                {createItem.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Item */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('reference.catalog.confirmDeleteItemBody')}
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
