/**
 * ============================================================================
 * @file BillingBlockNode.tsx
 * @description Node blok tagihan interaktif bergaya spreadsheet pada
 *              `@xyflow/react` Billing Canvas (`Agency & Port Dues`,
 *              `Pilotage & Escort Tug`, `Crewing Formalities`,
 *              `Reimbursement & Handling Fee 15%`, `Optional / Shifting / Towing`).
 *
 * ALUR KERJA (BILLING BLOCK NODE):
 * 1. Merender header blok berisi jumlah baris & subtotal blok secara real-time.
 * 2. Merender tabel sebaris (`No | Date | Description & Interactive Formula | Amount`)
 *    dengan dukungan sunting cepat pada klik sel, pill parameter formula interaktif
 *    (termasuk `multiplier_pct` 100%, `days`/`trips`/`hours`/`exchange_rate`/
 *    `deduction_amount`), highlight kuning `.row-revision-changed`, dan preview lampiran.
 * 3. Menyediakan baris footer `+ Tambah Baris ke Bawah` (tekan Enter atau klik
 *    tambah) serta tombol Inspector untuk panel kanan.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { format } from 'date-fns'
import { useTranslation } from 'react-i18next'
import {
  Check,
  Eye,
  Paperclip,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '@/api/client'
import { formatAmount, formatDate } from '@/lib/format'
import { seenServiceItem, serviceItemLookup } from '@/lib/lookups'
import type {
  JobOrderItem,
  JobOrderItemAttachment,
  PriceQuote,
  ServicePricingType,
} from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { paramNum, paramText, type BlockDefinition, type BlockKind } from './canvasHelpers'

// ============================================================================
// 1. DEFINISI TIPE DATA & INLINE EDITING (TYPES)
// ============================================================================

export type QuickAddRowDraft = {
  serviceItemId?: string | null
  categoryId?: string | null
  pricingType?: ServicePricingType
  serviceDate: string
  description: string
  amount: string
}

export type InlineFormulaPatch = {
  multiplier_pct?: number
  days?: number
  trips?: number
  hours?: number
  exchange_rate?: number
  deduction_amount?: number
}

export type BillingBlockNodeData = {
  jobOrderId: string
  block: BlockDefinition
  items: JobOrderItem[]
  currency: string
  addedIds: Set<string>
  changedIds: Set<string>
  selectedItemId: string | null
  canAdd: boolean
  canPrice: boolean
  canSeeCost: boolean
  globalFxRate: string
  onSelectItem: (item: JobOrderItem) => void
  onUpdateRow: (item: JobOrderItem, payload: Record<string, unknown>) => Promise<void>
  onUpdateFormula: (item: JobOrderItem, patch: InlineFormulaPatch) => Promise<void>
  onAddRow: (blockKind: BlockKind, draft: QuickAddRowDraft) => Promise<void>
  onDeleteRow: (item: JobOrderItem) => void
  onOpenAttachments: (item: JobOrderItem) => void
  onPreviewAttachment: (file: JobOrderItemAttachment, description: string) => void
}

export type BillingBlockFlowNode = Node<BillingBlockNodeData, 'billingBlock'>

type ActiveCellEdit =
  | { itemId: string; field: 'date' | 'description' | 'amount' | 'multiplier' | 'fx' | 'deduction'; value: string }
  | null

// ============================================================================
// 2. KOMPONEN NODE (BILLING BLOCK SPREADSHEET NODE)
// ============================================================================

/**
 * Node blok kelompok tagihan pada Billing Canvas dengan tabel inline Excel-like
 * dan chip formula maritim interaktif.
 */
export default function BillingBlockNode({ data }: NodeProps<BillingBlockFlowNode>) {
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const {
    jobOrderId,
    block,
    items,
    currency,
    addedIds,
    changedIds,
    selectedItemId,
    canAdd,
    canPrice,
    globalFxRate,
    onSelectItem,
    onUpdateRow,
    onUpdateFormula,
    onAddRow,
    onDeleteRow,
    onOpenAttachments,
    onPreviewAttachment,
  } = data

  const catalogLookup = useMemo(() => serviceItemLookup(), [])
  const [cellEdit, setCellEdit] = useState<ActiveCellEdit>(null)
  const [savingCell, setSavingCell] = useState(false)
  const [draftServiceItemId, setDraftServiceItemId] = useState<string | null>(null)
  const [draftDesc, setDraftDesc] = useState('')
  const [draftDate, setDraftDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [draftAmount, setDraftAmount] = useState('')
  const [addingRow, setAddingRow] = useState(false)

  const draftCatalog = seenServiceItem(draftServiceItemId)
  const draftPricingType: ServicePricingType = draftCatalog?.pricing_type ?? 'ad_hoc'

  // Pratinjau rumus & GR kapal otomatis saat memilih item Tariff Menu di Quick-Add
  const { data: draftQuote, isFetching: draftQuoteLoading } = useQuery({
    queryKey: ['canvas-quick-add-quote', jobOrderId, draftServiceItemId, draftDate, globalFxRate],
    enabled: Boolean(jobOrderId && draftServiceItemId && draftDate),
    queryFn: async () =>
      (
        await api.get<{ data: PriceQuote }>(
          `/service-items/${draftServiceItemId}/price-quote`,
          {
            params: {
              job_order_id: jobOrderId,
              service_date: draftDate,
              ...(globalFxRate.trim() ? { exchangeRate: globalFxRate.trim() } : {}),
            },
          },
        )
      ).data.data,
  })

  const blockTotal = items.reduce(
    (sum, row) => sum + (row.billing_amount != null ? Number(row.billing_amount) : 0),
    0,
  )

  const commitCellEdit = async (item: JobOrderItem) => {
    if (!cellEdit || cellEdit.itemId !== item.id) return
    setSavingCell(true)
    try {
      if (cellEdit.field === 'date' && cellEdit.value) {
        await onUpdateRow(item, { serviceDate: cellEdit.value })
      } else if (cellEdit.field === 'description' && cellEdit.value.trim()) {
        await onUpdateRow(item, { description: cellEdit.value.trim() })
      } else if (cellEdit.field === 'amount' && cellEdit.value.trim() !== '') {
        const pType = item.service_item?.pricing_type ?? 'ad_hoc'
        if (pType === 'cost_plus_percent') {
          await onUpdateRow(item, { cost: cellEdit.value.trim() })
        } else if (pType === 'ad_hoc' || item.billing_overridden) {
          await onUpdateRow(item, { billingAmount: cellEdit.value.trim() })
        } else {
          await onUpdateRow(item, { unitPrice: cellEdit.value.trim() })
        }
      } else if (cellEdit.field === 'multiplier' && cellEdit.value.trim() !== '') {
        await onUpdateFormula(item, { multiplier_pct: Number(cellEdit.value) })
      } else if (cellEdit.field === 'fx' && cellEdit.value.trim() !== '') {
        await onUpdateFormula(item, { exchange_rate: Number(cellEdit.value) })
      } else if (cellEdit.field === 'deduction' && cellEdit.value.trim() !== '') {
        await onUpdateFormula(item, { deduction_amount: Number(cellEdit.value) })
      }
      setCellEdit(null)
    } finally {
      setSavingCell(false)
    }
  }

  const handlePickTariff = (id: string | null) => {
    const prev = seenServiceItem(draftServiceItemId)
    const next = seenServiceItem(id)
    setDraftServiceItemId(id)
    if (next && (draftDesc.trim() === '' || draftDesc === prev?.name)) {
      setDraftDesc(next.name)
    }
    if (next && next.pricing_type !== 'ad_hoc' && next.pricing_type !== 'cost_plus_percent') {
      setDraftAmount('')
    }
  }

  const handleAddSubmit = async () => {
    const resolvedDesc = draftDesc.trim() || draftCatalog?.name || ''
    if (!resolvedDesc || addingRow) return
    setAddingRow(true)
    try {
      await onAddRow(block.kind, {
        serviceItemId: draftServiceItemId,
        categoryId: draftCatalog?.category_id ?? null,
        pricingType: draftPricingType,
        serviceDate: draftDate,
        description: resolvedDesc,
        amount: draftAmount.trim(),
      })
      setDraftServiceItemId(null)
      setDraftDesc('')
      setDraftAmount('')
    } finally {
      setAddingRow(false)
    }
  }

  return (
    <div className="w-[690px] rounded-2xl border border-border bg-card text-card-foreground shadow-md">
      <Handle
        type="target"
        position={Position.Top}
        className="!h-3 !w-3 !border-2 !border-background !bg-primary"
      />

      {/* Header Blok (Area Drag Node) */}
      <div className="flex items-center justify-between gap-3 rounded-t-2xl border-b border-border bg-muted/50 px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary font-mono text-[10px] font-bold text-primary-foreground">
              {block.order}
            </span>
            <h3 className="truncate text-xs font-bold text-foreground sm:text-sm">
              {isId ? block.titleId : block.title}
            </h3>
            <Badge variant="outline" className="rounded-full font-mono text-[10px]">
              {items.length}
            </Badge>
          </div>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{block.subtitle}</p>
        </div>

        <div className="text-right">
          <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
            Subtotal
          </span>
          <span className="font-mono text-xs font-bold text-foreground tabular-nums sm:text-sm">
            {currency} {formatAmount(blockTotal.toFixed(2))}
          </span>
        </div>
      </div>

      {/* Tabel Spreadsheet Inline (`nodrag nowheel` agar input bebas diklik/ketik) */}
      <div className="nodrag nowheel">
        <div className="grid grid-cols-[36px_94px_1fr_118px_72px] border-b border-border/70 bg-muted/30 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          <div>{t('invoices.lineNo')}</div>
          <div>{t('jobSheet.col.serviceDate')}</div>
          <div>
            {t('jobSheet.col.description')} &amp;{' '}
            {isId ? 'Formula Interaktif' : 'Interactive Formula'}
          </div>
          <div className="text-right">{t('invoices.amount')}</div>
          <div className="text-right">{t('common.actions')}</div>
        </div>

        <div className="divide-y divide-border/70">
          {items.length === 0 && (
            <div className="px-4 py-4 text-center text-xs text-muted-foreground">
              {isId
                ? 'Belum ada baris di blok ini — tambahkan baris di bawah.'
                : 'No rows in this block yet — add one below.'}
            </div>
          )}

          {items.map((item, idx) => {
            const isHighlighted = addedIds.has(item.id) || changedIds.has(item.id)
            const isSelected = selectedItemId === item.id
            const multiplierPct = paramNum(item.formula_params, 'multiplier_pct', 100)
            const deductionAmt = paramNum(item.formula_params, 'deduction_amount', 0)
            const fxRate =
              paramText(item.formula_params, 'exchange_rate') || item.exchange_rate || ''
            const firstPreview =
              item.attachments.find((a) => a.can_download !== false) ?? null
            const pricingType = item.service_item?.pricing_type ?? 'ad_hoc'
            const editableAmtValue =
              pricingType === 'cost_plus_percent'
                ? (item.cost ?? '')
                : pricingType === 'ad_hoc' || item.billing_overridden
                  ? (item.billing_amount ?? '')
                  : (item.unit_price ?? item.billing_amount ?? '')

            return (
              <div
                key={item.id}
                data-testid="canvas-block-row"
                className={`grid grid-cols-[36px_94px_1fr_118px_72px] items-start gap-1 px-2 py-2 text-xs transition-colors ${
                  isHighlighted
                    ? 'row-revision-changed'
                    : isSelected
                      ? 'bg-accent/50'
                      : 'hover:bg-muted/25'
                }`}
              >
                {/* No */}
                <div className="pt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {idx + 1}
                </div>

                {/* Date (klik untuk ubah sebaris) */}
                <div>
                  {cellEdit?.itemId === item.id && cellEdit.field === 'date' ? (
                    <div className="flex items-center gap-0.5">
                      <Input
                        type="date"
                        autoFocus
                        className="h-7 px-1 font-mono text-[10px]"
                        value={cellEdit.value}
                        onChange={(e) => setCellEdit({ ...cellEdit, value: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitCellEdit(item)
                          if (e.key === 'Escape') setCellEdit(null)
                        }}
                      />
                      <button
                        type="button"
                        disabled={savingCell}
                        onClick={() => void commitCellEdit(item)}
                        className="rounded p-0.5 text-emerald-700 hover:bg-muted"
                      >
                        <Check className="size-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAdd}
                      onClick={() =>
                        canAdd &&
                        setCellEdit({
                          itemId: item.id,
                          field: 'date',
                          value: item.service_date,
                        })
                      }
                      className="rounded px-1 py-0.5 text-left font-mono text-[11px] text-foreground hover:bg-muted disabled:pointer-events-none"
                    >
                      {formatDate(item.service_date)}
                    </button>
                  )}
                </div>

                {/* Description + Interactive Formula Chips */}
                <div className="min-w-0 pr-1">
                  {cellEdit?.itemId === item.id && cellEdit.field === 'description' ? (
                    <div className="flex items-center gap-1">
                      <Input
                        autoFocus
                        className="h-7 text-xs"
                        value={cellEdit.value}
                        onChange={(e) => setCellEdit({ ...cellEdit, value: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitCellEdit(item)
                          if (e.key === 'Escape') setCellEdit(null)
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-6"
                        disabled={savingCell}
                        onClick={() => void commitCellEdit(item)}
                      >
                        <Check className="size-3.5 text-emerald-700" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-6"
                        onClick={() => setCellEdit(null)}
                      >
                        <X className="size-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAdd}
                      onClick={() =>
                        canAdd &&
                        setCellEdit({
                          itemId: item.id,
                          field: 'description',
                          value: item.description,
                        })
                      }
                      className="w-full rounded px-1 py-0.5 text-left font-medium text-foreground hover:bg-muted disabled:pointer-events-none"
                    >
                      {item.description}
                    </button>
                  )}

                  {/* Formula Chips (100% multiplier, FX, deduction, crew, diff) */}
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {item.crew_name && (
                      <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[10px]">
                        {item.crew_name}
                      </Badge>
                    )}

                    {/* Pill Editable Multiplier % */}
                    {cellEdit?.itemId === item.id && cellEdit.field === 'multiplier' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-primary bg-background px-1.5 py-0.5">
                        <Input
                          type="number"
                          min={0}
                          max={1000}
                          step="1"
                          autoFocus
                          className="h-5 w-14 border-0 p-0 font-mono text-[10px] focus-visible:ring-0"
                          value={cellEdit.value}
                          onChange={(e) => setCellEdit({ ...cellEdit, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitCellEdit(item)
                            if (e.key === 'Escape') setCellEdit(null)
                          }}
                        />
                        <span className="text-[10px]">%</span>
                        <button
                          type="button"
                          disabled={savingCell}
                          onClick={() => void commitCellEdit(item)}
                          className="text-emerald-700"
                        >
                          <Check className="size-3" />
                        </button>
                      </span>
                    ) : (
                      (canPrice || multiplierPct !== 100) &&
                      pricingType !== 'ad_hoc' && (
                        <button
                          type="button"
                          disabled={!canPrice}
                          title={isId ? 'Ubah persentase multiplier' : 'Edit tariff multiplier %'}
                          onClick={() =>
                            setCellEdit({
                              itemId: item.id,
                              field: 'multiplier',
                              value: String(multiplierPct),
                            })
                          }
                          className="rounded-full border border-border bg-muted/60 px-1.5 py-0 font-mono text-[10px] font-semibold text-foreground hover:border-primary disabled:pointer-events-none"
                        >
                          × {multiplierPct}%
                        </button>
                      )
                    )}

                    {/* Pill Kurs FX jika ada */}
                    {fxRate && (
                      <button
                        type="button"
                        disabled={!canPrice}
                        onClick={() =>
                          setCellEdit({
                            itemId: item.id,
                            field: 'fx',
                            value: String(fxRate),
                          })
                        }
                        className="rounded-full border border-border bg-muted/40 px-1.5 py-0 font-mono text-[10px] text-muted-foreground hover:border-primary hover:text-foreground disabled:pointer-events-none"
                      >
                        FX {fxRate}
                      </button>
                    )}

                    {/* Pill Deduction jika ada */}
                    {deductionAmt > 0 && (
                      <Badge
                        variant="outline"
                        className="rounded-full border-amber-300 bg-amber-50 px-1.5 py-0 font-mono text-[10px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                      >
                        - {formatAmount(deductionAmt)}
                      </Badge>
                    )}

                    {item.handling_fee_mode === 'separate_line' && (
                      <Badge variant="outline" className="rounded-full px-1.5 py-0 text-[10px]">
                        + Fee {item.fee_pct ?? '15'}%
                      </Badge>
                    )}

                    {isHighlighted && (
                      <Badge
                        variant="outline"
                        className="rounded-full border-amber-400 bg-amber-100/80 px-1.5 py-0 text-[10px] font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                      >
                        {addedIds.has(item.id)
                          ? isId
                            ? 'Baru'
                            : 'Added'
                          : isId
                            ? 'Berubah'
                            : 'Changed'}
                      </Badge>
                    )}
                  </div>

                  {item.formula_text && (
                    <div className="mt-1 rounded bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {item.formula_text}
                    </div>
                  )}
                </div>

                {/* Amount (klik untuk ubah cepat harga/biaya) */}
                <div className="text-right">
                  {cellEdit?.itemId === item.id && cellEdit.field === 'amount' ? (
                    <div className="flex items-center justify-end gap-0.5">
                      <Input
                        type="number"
                        step="0.01"
                        autoFocus
                        className="h-7 w-20 px-1 text-right font-mono text-[11px]"
                        value={cellEdit.value}
                        onChange={(e) => setCellEdit({ ...cellEdit, value: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitCellEdit(item)
                          if (e.key === 'Escape') setCellEdit(null)
                        }}
                      />
                      <button
                        type="button"
                        disabled={savingCell}
                        onClick={() => void commitCellEdit(item)}
                        className="rounded p-0.5 text-emerald-700 hover:bg-muted"
                      >
                        <Check className="size-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canPrice}
                      onClick={() =>
                        canPrice &&
                        setCellEdit({
                          itemId: item.id,
                          field: 'amount',
                          value: String(editableAmtValue),
                        })
                      }
                      className="w-full rounded px-1 py-0.5 text-right font-mono text-[11px] font-semibold text-foreground tabular-nums hover:bg-muted disabled:pointer-events-none"
                    >
                      {formatAmount(item.billing_amount)}
                    </button>
                  )}
                  <span className="block px-1 text-[9px] text-muted-foreground">
                    {t(`jobSheet.status.${item.pricing_status}`)}
                  </span>
                </div>

                {/* Aksi: Preview Lampiran, Inspector, Hapus */}
                <div className="flex items-center justify-end gap-0.5">
                  {firstPreview ? (
                    <button
                      type="button"
                      title={isId ? 'Pratinjau lampiran' : 'Preview attachment'}
                      onClick={() => onPreviewAttachment(firstPreview, item.description)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Eye className="size-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      title={t('jobSheet.attachments.menu')}
                      onClick={() => onOpenAttachments(item)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Paperclip className="size-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    title={isId ? 'Buka Inspector' : 'Open Inspector'}
                    onClick={() => onSelectItem(item)}
                    className={`rounded p-1 hover:bg-muted ${
                      isSelected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <SlidersHorizontal className="size-3.5" />
                  </button>
                  {canAdd && (
                    <button
                      type="button"
                      title={t('common.delete')}
                      onClick={() => onDeleteRow(item)}
                      className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Baris Tambah Cepat: "+ Tambah Baris ke Bawah" (dengan pemilih Tariff Menu otomatis) */}
        {canAdd && (
          <div className="space-y-1.5 rounded-b-2xl border-t border-border bg-muted/20 px-2 py-2">
            {/* Baris 1: Pilih Tariff Menu Preset (otomatis tarik GR kapal & rumus) */}
            <div className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <SearchableSelect
                  {...catalogLookup}
                  clearable
                  placeholder={
                    isId
                      ? 'Pilih Tariff Menu (Portdues, Pilotage, VTS, Escort Tug, Agency Fee…) — hitung otomatis dari GR kapal'
                      : 'Pick Tariff Menu preset (Portdues, Pilotage, VTS, Escort Tug…) — auto-calculates from vessel GR'
                  }
                  value={draftServiceItemId}
                  onChange={handlePickTariff}
                />
              </div>
              {draftServiceItemId && (
                <Badge variant="outline" className="shrink-0 rounded-full font-mono text-[10px]">
                  {draftCatalog?.code ?? 'TARIFF'}
                </Badge>
              )}
            </div>

            {/* Pratinjau Rumus & GR Kapal Otomatis saat Tariff Menu dipilih */}
            {draftServiceItemId && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Sparkles className="size-3 shrink-0 text-foreground" />
                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                    {draftQuoteLoading
                      ? isId
                        ? 'Menghitung tarif dari GR kapal…'
                        : 'Calculating from vessel GR…'
                      : draftQuote?.formula_text
                        ? draftQuote.formula_text
                        : draftQuote?.resolved_gt
                          ? `GR ${draftQuote.resolved_gt}`
                          : draftQuote?.unit_price != null
                            ? `${currency} ${formatAmount(draftQuote.unit_price)}`
                            : draftPricingType === 'cost_plus_percent'
                              ? isId
                                ? `Reimbursement +${draftQuote?.fee_pct ?? '15'}% handling (isi cost)`
                                : `Reimbursement +${draftQuote?.fee_pct ?? '15'}% handling (enter cost)`
                              : isId
                                ? 'Tarif manual'
                                : 'Manual amount'}
                  </span>
                </div>
                {draftQuote?.billing_amount != null && (
                  <span className="shrink-0 font-mono text-[11px] font-bold text-foreground tabular-nums">
                    = {currency} {formatAmount(draftQuote.billing_amount)}
                  </span>
                )}
              </div>
            )}

            {/* Baris 2: Tanggal, Deskripsi, Nominal (Manual / Cost) & Tombol Tambah */}
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                className="h-7 w-[112px] shrink-0 bg-card px-1.5 font-mono text-[10px]"
                value={draftDate}
                onChange={(e) => setDraftDate(e.target.value)}
              />
              <Input
                placeholder={isId ? '+ Tambah baris ke bawah (Enter)…' : '+ Add row below (Enter)…'}
                className="h-7 flex-1 bg-card text-xs"
                value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void handleAddSubmit()
                  }
                }}
              />
              {canPrice &&
                (!draftServiceItemId ||
                  draftPricingType === 'ad_hoc' ||
                  draftPricingType === 'cost_plus_percent') && (
                  <Input
                    type="number"
                    step="0.01"
                    placeholder={
                      draftPricingType === 'cost_plus_percent'
                        ? isId
                          ? `Cost (${currency})`
                          : `Cost (${currency})`
                        : currency
                    }
                    className="h-7 w-24 shrink-0 bg-card text-right font-mono text-xs"
                    value={draftAmount}
                    onChange={(e) => setDraftAmount(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void handleAddSubmit()
                      }
                    }}
                  />
                )}
              <Button
                type="button"
                size="sm"
                className="h-7 shrink-0 rounded-full bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:bg-gold-600"
                disabled={(!draftDesc.trim() && !draftServiceItemId) || addingRow}
                onClick={() => void handleAddSubmit()}
              >
                <Plus className="mr-1 size-3" />
                {isId ? 'Tambah' : 'Add'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
