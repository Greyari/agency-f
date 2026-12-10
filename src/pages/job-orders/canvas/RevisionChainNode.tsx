/**
 * ============================================================================
 * @file RevisionChainNode.tsx
 * @description Node rantai revisi invoice (`Rev 1 / Proforma -> Rev 2 -> Final`)
 *              pada `@xyflow/react` Billing Canvas, menampilkan nomor tampilan,
 *              status, total tagihan, informasi cicilan (`paid_amount` /
 *              `balance_due`), dan tombol buka detail/pratinjau dokumen AST.
 *
 * ALUR KERJA (REVISION CHAIN NODE):
 * 1. Menerima ringkasan satu invoice pada panggilan kapal aktif.
 * 2. Merender status warna monokrom/semantik, nilai total, serta sisa tagihan.
 * 3. Memungkinkan pengguna membuka modal pratinjau AST (`onPreviewInvoice`)
 *    atau langsung menuju halaman detail invoice (`/invoices/:id`).
 * ============================================================================
 */

import { Link } from 'react-router-dom'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, Eye, ReceiptText } from 'lucide-react'
import { formatCurrencyAmount, formatDate } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import type { BillingSummary } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

// ============================================================================
// 1. DEFINISI TIPE NODE (NODE DATA & TYPE)
// ============================================================================

export type RevisionInvoiceSummary = BillingSummary['invoices'][number] & {
  paid_amount?: string
  balance_due?: string
}

export type RevisionChainNodeData = {
  invoice: RevisionInvoiceSummary
  currency: string
  index: number
  onPreviewInvoice: (invoiceId: string) => void
  previewLoadingId?: string | null
}

export type RevisionChainFlowNode = Node<RevisionChainNodeData, 'revisionChain'>

// ============================================================================
// 2. KOMPONEN NODE (REVISION CHAIN NODE)
// ============================================================================

/**
 * Node satu revisi/invoice pada rantai penagihan kapal di Billing Canvas.
 */
export default function RevisionChainNode({ data }: NodeProps<RevisionChainFlowNode>) {
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const { invoice, currency, index, onPreviewInvoice, previewLoadingId } = data

  const paidNum = invoice.paid_amount != null ? Number(invoice.paid_amount) : 0
  const balanceNum = invoice.balance_due != null ? Number(invoice.balance_due) : 0
  const isLoadingPreview = previewLoadingId === invoice.id

  return (
    <div
      className={`w-[260px] rounded-2xl border bg-card p-3.5 text-card-foreground shadow-sm ${
        invoice.status === 'void'
          ? 'border-border/60 opacity-75'
          : invoice.status === 'paid'
            ? 'border-emerald-400/70'
            : 'border-border'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-background !bg-muted-foreground"
      />

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <ReceiptText className="size-3" />
            <span>
              Rev {invoice.revision || index + 1} · {t(`invoices.${invoice.type}`)}
            </span>
          </div>
          <p className="mt-0.5 truncate font-mono text-xs font-bold text-foreground">
            {invoice.display_number || t('invoices.draftShort')}
          </p>
        </div>

        <Badge variant={invoiceStatusVariant[invoice.status]} className="rounded-full text-[10px]">
          {t(`invoices.${invoice.status}`)}
        </Badge>
      </div>

      <div className="mt-2.5 flex items-baseline justify-between gap-2 border-t border-border/60 pt-2">
        <span className="text-[11px] text-muted-foreground">
          {invoice.invoice_date ? formatDate(invoice.invoice_date) : t('invoices.draftShort')}
        </span>
        <span className="font-mono text-sm font-bold text-foreground tabular-nums">
          {formatCurrencyAmount(currency, invoice.total)}
        </span>
      </div>

      {paidNum > 0 && (
        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-2 py-1 text-[10px]">
          <span className="text-emerald-700 dark:text-emerald-400">
            {t('invoices.paidAmount')}: {formatCurrencyAmount(currency, paidNum)}
          </span>
          {balanceNum > 0 && (
            <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
              {isId ? 'Sisa' : 'Bal'}: {formatCurrencyAmount(currency, balanceNum)}
            </span>
          )}
        </div>
      )}

      <div className="nodrag nopan mt-2.5 flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 flex-1 rounded-full px-2.5 text-[11px]"
          disabled={isLoadingPreview}
          onClick={() => onPreviewInvoice(invoice.id)}
        >
          <Eye className="mr-1 size-3" />
          {isLoadingPreview ? t('common.loading') : isId ? 'Pratinjau AST' : 'AST Preview'}
        </Button>
        <Button asChild variant="ghost" size="icon" className="size-7 rounded-full">
          <Link
            to={`/invoices/${invoice.id}`}
            title={isId ? 'Buka detail invoice' : 'Open invoice detail'}
          >
            <ExternalLink className="size-3.5" />
          </Link>
        </Button>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-background !bg-muted-foreground"
      />
    </div>
  )
}
