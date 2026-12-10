/**
 * ============================================================================
 * @file MasterVesselNode.tsx
 * @description Node akar `@xyflow/react` pada Billing Canvas yang menampilkan
 *              identitas panggilan kapal (Vessel, Tug+Barge Combined GR, Flag/Trade,
 *              Client Bill To, Attn, Subject) serta input kurs global `USD → IDR`.
 *
 * ALUR KERJA (MASTER VESSEL NODE):
 * 1. Menerima data `JobOrder`, gabungan `GR (Gross Ton)`, serta kurs FX aktif.
 * 2. Menyediakan input kurs `USD → IDR` (`nodrag nopan`) dan tombol terapkan
 *    massal ke item FX yang membutuhkan pembaruan kurs.
 * 3. Mengekspos `<Handle>` keluar ke blok tagihan dan rantai revisi invoice.
 * ============================================================================
 */

import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { useTranslation } from 'react-i18next'
import { Anchor, ArrowRightLeft, Ship } from 'lucide-react'
import type { JobOrder } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { parseGr } from './canvasHelpers'

// ============================================================================
// 1. DEFINISI TIPE NODE (NODE DATA & TYPE)
// ============================================================================

export type MasterVesselNodeData = {
  jobOrder: JobOrder
  globalFxRate: string
  onChangeGlobalFxRate: (next: string) => void
  onApplyFxToItems: () => void
  applyingFx?: boolean
  fxItemCount: number
}

export type MasterVesselFlowNode = Node<MasterVesselNodeData, 'masterVessel'>

// ============================================================================
// 2. KOMPONEN NODE (MASTER VESSEL & EXCHANGE RATE NODE)
// ============================================================================

/**
 * Node induk panggilan kapal dan kurs valuta asing global pada Billing Canvas.
 */
export default function MasterVesselNode({ data }: NodeProps<MasterVesselFlowNode>) {
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const {
    jobOrder,
    globalFxRate,
    onChangeGlobalFxRate,
    onApplyFxToItems,
    applyingFx,
    fxItemCount,
  } = data

  const primaryGr = parseGr(jobOrder.vessel?.grt_numeric ?? jobOrder.vessel?.grt)
  const secondaryGr = parseGr(
    jobOrder.secondary_vessel?.grt_numeric ?? jobOrder.secondary_vessel?.grt,
  )
  const totalGr = primaryGr + secondaryGr
  const tradeType = jobOrder.vessel?.trade_type ?? 'foreign'

  return (
    <div className="w-[360px] rounded-2xl border-2 border-primary/80 bg-card text-card-foreground shadow-md">
      {/* Header Kapal */}
      <div className="flex items-start justify-between gap-2 rounded-t-[14px] bg-primary px-4 py-3 text-primary-foreground">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium opacity-80">
            <Ship className="size-3.5" />
            <span className="font-mono">{jobOrder.jo_number}</span>
            <span>·</span>
            <span className="uppercase">{jobOrder.status}</span>
          </div>
          <h3 className="mt-0.5 truncate text-sm font-bold">
            {jobOrder.vessel_name}
            {jobOrder.secondary_vessel_name ? ` / ${jobOrder.secondary_vessel_name}` : ''}
          </h3>
        </div>
        <Badge
          variant="secondary"
          className="shrink-0 rounded-full bg-background/15 px-2 py-0.5 font-mono text-[11px] text-primary-foreground"
        >
          {jobOrder.currency}
        </Badge>
      </div>

      {/* Informasi Bill To, Subject, GR & Kurs Global */}
      <div className="space-y-3 p-4 text-xs">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-border/70 bg-muted/30 p-2.5">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('board.client')}
            </span>
            <span className="mt-0.5 line-clamp-2 font-semibold text-foreground">
              {jobOrder.owner_name ?? t('board.noClient')}
            </span>
          </div>

          <div className="rounded-xl border border-border/70 bg-muted/30 p-2.5">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('board.grt')} / Flag
            </span>
            <span className="mt-0.5 block font-mono font-semibold text-foreground tabular-nums">
              {totalGr > 0 ? `${totalGr.toLocaleString()} GR` : jobOrder.vessel?.grt || '—'}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {jobOrder.vessel?.flag || '—'} ·{' '}
              {tradeType === 'domestic' ? 'Domestic' : 'Foreign'}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2">
          <span className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <Anchor className="size-3" />
            {t('invoices.subject')}
          </span>
          <p className="mt-0.5 line-clamp-2 font-medium text-foreground">
            {jobOrder.subject || jobOrder.vessel_name}
          </p>
        </div>

        {/* Kontrol Kurs FX Global (USD -> IDR) */}
        <div className="nodrag nopan space-y-1.5 rounded-xl border border-border bg-muted/30 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`canvas-fx-${jobOrder.id}`}
              className="flex items-center gap-1 text-[11px] font-semibold text-foreground"
            >
              <ArrowRightLeft className="size-3" />
              {isId ? 'Kurs Global (USD → IDR)' : 'Global FX (USD → IDR)'}
            </label>
            <span className="font-mono text-[10px] text-muted-foreground">
              {fxItemCount} {isId ? 'item FX' : 'FX item(s)'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Input
              id={`canvas-fx-${jobOrder.id}`}
              type="number"
              min="1"
              step="1"
              className="h-8 bg-card font-mono text-xs tabular-nums"
              value={globalFxRate}
              onChange={(e) => onChangeGlobalFxRate(e.target.value)}
            />
            {fxItemCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 rounded-full px-3 text-[11px]"
                disabled={applyingFx || !globalFxRate.trim()}
                onClick={onApplyFxToItems}
              >
                {isId ? 'Terapkan' : 'Apply'}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Handle Keluar ke Blok Tagihan (bawah) & Rantai Revisi (kanan) */}
      <Handle
        type="source"
        position={Position.Bottom}
        id="blocks"
        className="!h-3 !w-3 !border-2 !border-background !bg-primary"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="revisions"
        className="!h-3 !w-3 !border-2 !border-background !bg-primary"
      />
    </div>
  )
}
