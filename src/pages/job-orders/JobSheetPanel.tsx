/**
 * ============================================================================
 * @file JobSheetPanel.tsx
 * @description Panel 1-Screen Live Billing Sheet untuk satu Job Order:
 *              - Tabel bergaya spreadsheet (`No. | Date | Description & Formula | Amount`)
 *              - Pemindahan urutan baris `↑` / `↓` (`PUT /job-orders/{id}/items/reorder`)
 *              - Sunting cepat sebaris (inline quick-edit) maupun editor penuh
 *              - Tambah massal per kru (`CrewBatchItemDialog`) dari Call Crew Roster
 *              - Highlight kuning web-only (`.row-revision-changed`) untuk item baru/berubah
 *                sejak revisi invoice terakhir (`GET /job-orders/{id}/billing-diff`)
 *              - Pratinjau lampiran (`AttachmentPreviewDialog` & `JobSheetAttachmentsDialog`)
 *              - Sinkronisasi 1-klik ke invoice (`SyncBillingSheetDialog`) & Unduh PDF
 *
 * ALUR KERJA (LIVE BILLING SHEET FLOW):
 * 1. Memuat daftar item (`GET /job-orders/{id}/items`), diff revisi (`billing-diff`),
 *    dan ringkasan invoice (`billing-summary`).
 * 2. Merender toolbar aksi (Tambah Item, Batch Crew, Sync & Save Revision, Download PDF)
 *    serta banner informasi highlight kuning bila ada perubahan pasca-revisi terakhir.
 * 3. Merender tabel penuh di desktop (`md:block`) dan kartu bertumpuk di mobile (`md:hidden`).
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardList,
  Download,
  Eye,
  MoreHorizontal,
  MoreVertical,
  Paperclip,
  Pencil,
  PencilLine,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatAmount, formatDate, formatQty } from '@/lib/format'
import { useCan } from '@/store/auth'
import type {
  BillingDiff,
  BillingSummary,
  JobOrder,
  JobOrderItem,
  JobOrderItemAttachment,
  JobSheetMeta,
  PriceSource,
  PricingStatus,
} from '@/types'
import AttachmentPreviewDialog from '@/components/AttachmentPreviewDialog'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import CrewBatchItemDialog from './CrewBatchItemDialog'
import JobSheetAttachmentsDialog from './JobSheetAttachmentsDialog'
import SyncBillingSheetDialog from './SyncBillingSheetDialog'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & STATUS MAPS)
// ============================================================================

const SOURCE_BADGE: Record<PriceSource, 'default' | 'secondary' | 'outline'> = {
  client_price: 'default',
  general_price: 'secondary',
  manual: 'outline',
}

const STATUS_CLASS: Record<PricingStatus, string> = {
  awaiting_cost:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  awaiting_price:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  ready:
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
}

type QuickEditState = {
  id: string
  serviceDate: string
  description: string
  qty: string
  unitPrice: string
  cost: string
}

// ============================================================================
// 2. KOMPONEN UTAMA (LIVE BILLING SHEET PANEL)
// ============================================================================

/**
 * 1-Screen Live Billing Sheet untuk satu Job Order: daftar item reorderable,
 * formula transparan, batch add crew, yellow revision highlight, dan 1-klik sync.
 */
export default function JobSheetPanel({
  jobOrder,
}: {
  jobOrder: Pick<JobOrder, 'id' | 'jo_number' | 'currency' | 'status'>
}) {
  // --- A. State, Kapabilitas & Query Data ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canAdd = useCan('jobitems.create')
  const canPrice = useCan('jobitems.price')
  const canSeeCost = useCan('costs.view')
  const canAttach = useCan('attachments.manage')
  const canInvoice = useCan('invoices.manage')

  const [deleteTarget, setDeleteTarget] = useState<JobOrderItem | null>(null)
  const [attachmentsFor, setAttachmentsFor] = useState<string | null>(null)
  const [previewAttachment, setPreviewAttachment] = useState<{
    file: JobOrderItemAttachment
    description: string
  } | null>(null)
  const [crewBatchOpen, setCrewBatchOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [quickEdit, setQuickEdit] = useState<QuickEditState | null>(null)
  const [downloadingPdf, setDownloadingPdf] = useState(false)

  // [Tahap 1] Muat item job sheet beserta metadata total
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['job-order-items', jobOrder.id],
    queryFn: async () =>
      (
        await api.get<{ data: JobOrderItem[]; meta: JobSheetMeta }>(
          `/job-orders/${jobOrder.id}/items`,
        )
      ).data,
  })
  const items = useMemo(() => data?.data ?? [], [data?.data])
  const meta = data?.meta

  // [Tahap 2] Muat diff terhadap revisi invoice terakhir (untuk highlight kuning)
  const { data: diffData } = useQuery({
    queryKey: ['billing-diff', jobOrder.id],
    queryFn: async () =>
      (await api.get<{ data: BillingDiff }>(`/job-orders/${jobOrder.id}/billing-diff`)).data
        .data,
  })

  // [Tahap 3] Muat daftar invoice terkait untuk Sync & 1-klik Download PDF
  const { data: billingData } = useQuery({
    queryKey: ['billing-summary', jobOrder.id],
    queryFn: async () =>
      (await api.get<{ data: BillingSummary }>(`/job-orders/${jobOrder.id}/billing-summary`))
        .data.data,
  })

  const addedIds = useMemo(
    () => new Set(diffData?.added_item_ids ?? []),
    [diffData?.added_item_ids],
  )
  const changedIds = useMemo(
    () => new Set(diffData?.changed_item_ids ?? []),
    [diffData?.changed_item_ids],
  )
  const diffCount = addedIds.size + changedIds.size

  const latestInvoice = useMemo(
    () => billingData?.invoices.find((inv) => inv.status !== 'void') ?? null,
    [billingData?.invoices],
  )

  // --- B. Refresh & Mutasi (Reorder, Quick-Edit, Hapus, Unduh PDF) ---
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['job-order-items', jobOrder.id] })
    void qc.invalidateQueries({ queryKey: ['billing-diff', jobOrder.id] })
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
    void qc.invalidateQueries({ queryKey: ['billing-summary', jobOrder.id] })
  }

  // [Tahap 4] Ubah urutan baris ↑ / ↓
  const reorder = useMutation({
    mutationFn: (orderedIds: string[]) =>
      api.put(`/job-orders/${jobOrder.id}/items/reorder`, { orderedIds }),
    onSuccess: () => {
      refresh()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const moveRow = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta
    if (nextIndex < 0 || nextIndex >= items.length) return
    const next = [...items]
    const [picked] = next.splice(index, 1)
    next.splice(nextIndex, 0, picked)
    reorder.mutate(next.map((row) => row.id))
  }

  // [Tahap 5] Simpan sunting cepat sebaris (inline quick-edit)
  const saveQuickEdit = useMutation({
    mutationFn: async (item: JobOrderItem): Promise<void> => {
      if (!quickEdit) return
      const payload: Record<string, unknown> = {}
      if (canAdd) {
        payload.description = quickEdit.description.trim()
        payload.serviceDate = quickEdit.serviceDate
        payload.qty = Number(quickEdit.qty) || 1
      }
      if (canPrice) {
        const pricingType = item.service_item?.pricing_type ?? 'ad_hoc'
        if (pricingType === 'cost_plus_percent') {
          if (quickEdit.cost.trim() !== '') payload.cost = quickEdit.cost.trim()
        } else if (quickEdit.unitPrice.trim() !== '') {
          payload.unitPrice = quickEdit.unitPrice.trim()
        }
      }
      await api.put(`/job-order-items/${item.id}`, payload)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setQuickEdit(null)
      refresh()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  // [Tahap 6] Hapus item job sheet terpilih
  const remove = useMutation({
    mutationFn: (item: JobOrderItem) => api.delete(`/job-order-items/${item.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      refresh()
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, t('common.error')))
      setDeleteTarget(null)
    },
  })

  // [Tahap 7] Unduh PDF invoice terbaru langsung dari Live Billing Sheet
  const handleDownloadLatestPdf = async () => {
    if (!latestInvoice) return
    setDownloadingPdf(true)
    try {
      const response = await api.get<Blob>(`/invoices/${latestInvoice.id}/pdf`, {
        responseType: 'blob',
      })
      const blobUrl = URL.createObjectURL(response.data)
      const anchor = document.createElement('a')
      anchor.href = blobUrl
      anchor.download = `${latestInvoice.display_number || jobOrder.jo_number}.pdf`.replace(
        /[/\\]/g,
        '-',
      )
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(blobUrl)
    } catch (e) {
      toast.error(getErrorMessage(e, t('invoices.downloadFailed')))
    } finally {
      setDownloadingPdf(false)
    }
  }

  const startQuickEdit = (item: JobOrderItem) => {
    setQuickEdit({
      id: item.id,
      serviceDate: item.service_date,
      description: item.description,
      qty: String(Number(item.qty)),
      unitPrice: item.unit_price ?? '',
      cost: item.cost ?? '',
    })
  }

  const canEdit = canAdd || canPrice
  const columns = 8 + (canSeeCost ? 1 : 0)
  const attachmentsItem = items.find((i) => i.id === attachmentsFor) ?? null

  // --- C. Render Panel Live Billing Sheet ---
  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs"
      aria-labelledby="job-sheet-title"
    >
      {/* Header Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="job-sheet-title" className="text-lg font-bold tracking-tight">
              {t('jobSheet.title')}
            </h2>
            {latestInvoice && (
              <Link
                to={`/invoices/${latestInvoice.id}`}
                className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 font-mono text-xs font-medium text-foreground hover:bg-accent"
              >
                {latestInvoice.display_number || t('invoices.draftShort')}
              </Link>
            )}
          </div>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {t('jobSheet.subtitle', { currency: jobOrder.currency })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAdd && jobOrder.status !== 'lost' && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-full px-3.5 text-xs font-semibold"
                onClick={() => setCrewBatchOpen(true)}
              >
                <Users className="mr-1.5 size-3.5" />
                {t('board.crewMultiSelect')}
              </Button>
              <Button
                asChild
                size="sm"
                className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
              >
                <Link to={`/job-orders/${jobOrder.id}/items/new`}>
                  <Plus className="mr-1.5 size-4" /> {t('jobSheet.addItem')}
                </Link>
              </Button>
            </>
          )}

          {canInvoice && jobOrder.status !== 'lost' && items.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3.5 text-xs font-semibold"
              onClick={() => setSyncOpen(true)}
            >
              <RefreshCw className="mr-1.5 size-3.5" />
              {t('board.syncSaveRevision')}
            </Button>
          )}

          {latestInvoice && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3.5 text-xs font-semibold"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadLatestPdf()}
            >
              <Download className="mr-1.5 size-3.5" />
              {downloadingPdf ? t('invoices.downloading') : t('invoices.downloadPdf')}
            </Button>
          )}
        </div>
      </div>

      {/* Banner Highlight Kuning Perubahan Pasca-Revisi Terakhir (Web Only) */}
      {diffData?.base_display_number && diffCount > 0 && (
        <div
          className="row-revision-changed flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-xs"
          data-testid="revision-diff-banner"
        >
          <span className="font-medium text-foreground">
            {t('board.revisionChanged', { number: diffData.base_display_number })} ·{' '}
            <strong className="font-mono">{addedIds.size}</strong>{' '}
            {isId ? 'baru' : 'added'},{' '}
            <strong className="font-mono">{changedIds.size}</strong>{' '}
            {isId ? 'diubah' : 'updated'}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {isId
              ? 'Highlight kuning hanya tampil di web sebagai penanda revisi.'
              : 'Yellow highlight is web-only to help compare against the previous issued revision.'}
          </span>
        </div>
      )}

      {/* Desktop Spreadsheet-Style Table (fits 1280px cleanly with zero clipping) */}
      <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
        <Table className="[&_td]:px-2 [&_th]:px-2">
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="w-12 whitespace-nowrap">{t('invoices.lineNo')}</TableHead>
              <TableHead className="w-24 whitespace-nowrap">{t('jobSheet.col.serviceDate')}</TableHead>
              <TableHead>{t('jobSheet.col.description')}</TableHead>
              <TableHead className="w-20 text-right">{t('jobSheet.col.qty')}</TableHead>
              <TableHead className="w-24 whitespace-nowrap text-right">
                {t('jobSheet.col.unitPrice')}
              </TableHead>
              {canSeeCost && (
                <TableHead className="w-28 whitespace-nowrap text-right">
                  {t('jobSheet.col.cost')} / {t('jobSheet.col.fee')}
                </TableHead>
              )}
              <TableHead className="w-28 whitespace-nowrap text-right">
                {t('jobSheet.col.billing')}
              </TableHead>
              <TableHead className="w-20 text-center">{t('jobSheet.col.files')}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={columns} className="py-4">
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              ))}
            {isError && !isLoading && (
              <TableRow>
                <TableCell colSpan={columns}>
                  <QueryError onRetry={() => void refetch()} />
                </TableCell>
              </TableRow>
            )}
            {!isLoading && !isError && items.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns} className="h-48">
                  <EmptyState
                    icon={<ClipboardList />}
                    title={t('common.noData')}
                    description={t('jobSheet.noItems')}
                  />
                </TableCell>
              </TableRow>
            )}
            {items.map((item, idx) => {
              const why = item.price_override_reason
              const marked =
                item.billing_overridden || (item.price_source === 'manual' && !!why)
              const hasDiscount = item.discount_pct != null && Number(item.discount_pct) > 0
              const isAdded = addedIds.has(item.id)
              const isChanged = changedIds.has(item.id)
              const isHighlighted = isAdded || isChanged
              const isEditingInline = quickEdit?.id === item.id
              const firstPreview = item.attachments.find((a) => a.can_download !== false) ?? null

              return (
                <TableRow
                  key={item.id}
                  data-testid="job-sheet-row"
                  className={isHighlighted ? 'row-revision-changed' : undefined}
                >
                  {/* No. & Tombol Urutan ↑ ↓ */}
                  <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                    <div className="flex items-center gap-1">
                      <span className="w-5 text-muted-foreground">{idx + 1}</span>
                      {canAdd && items.length > 1 && (
                        <div className="flex flex-col">
                          <button
                            type="button"
                            disabled={idx === 0 || reorder.isPending}
                            aria-label={`Move row ${idx + 1} up`}
                            onClick={() => moveRow(idx, -1)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowUp className="size-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === items.length - 1 || reorder.isPending}
                            aria-label={`Move row ${idx + 1} down`}
                            onClick={() => moveRow(idx, 1)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowDown className="size-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </TableCell>

                  {/* Tanggal Layanan */}
                  <TableCell className="whitespace-nowrap font-mono text-xs">
                    {isEditingInline && canAdd ? (
                      <Input
                        type="date"
                        className="h-8 w-32 text-xs"
                        value={quickEdit.serviceDate}
                        onChange={(e) =>
                          setQuickEdit((q) => (q ? { ...q, serviceDate: e.target.value } : q))
                        }
                      />
                    ) : (
                      formatDate(item.service_date)
                    )}
                  </TableCell>

                  {/* Deskripsi, Kategori, Kru, Sumber Harga, Status & Rumus Transparan */}
                  <TableCell className="min-w-52">
                    {isEditingInline && canAdd ? (
                      <Input
                        className="h-8 text-xs font-medium"
                        value={quickEdit.description}
                        onChange={(e) =>
                          setQuickEdit((q) => (q ? { ...q, description: e.target.value } : q))
                        }
                      />
                    ) : (
                      <div className="font-medium">{item.description}</div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                      {item.service_item && (
                        <span className="font-mono">{item.service_item.code}</span>
                      )}
                      {item.category?.name && (
                        <Badge variant="outline" className="rounded-full px-1.5 py-0 text-[10px] font-normal">
                          {item.category.name}
                        </Badge>
                      )}
                      <Badge variant="outline" className="rounded-full px-1.5 py-0 text-[10px] font-normal">
                        {t(`jobSheet.source.${item.source}`)}
                      </Badge>
                      <Badge
                        variant={SOURCE_BADGE[item.price_source]}
                        className="rounded-full px-1.5 py-0 text-[10px]"
                      >
                        {t(`jobSheet.priceSource.${item.price_source}`)}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`rounded-full px-1.5 py-0 text-[10px] ${STATUS_CLASS[item.pricing_status]}`}
                      >
                        {t(`jobSheet.status.${item.pricing_status}`)}
                      </Badge>
                      {item.crew_name && (
                        <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[10px] font-normal">
                          {t('invoices.crewTag', { name: item.crew_name })}
                        </Badge>
                      )}
                      {hasDiscount && (
                        <Badge variant="outline" className="rounded-full px-1.5 py-0 text-[10px] font-normal">
                          {t('invoices.discountPctTag', { pct: item.discount_pct })}
                        </Badge>
                      )}
                      {item.handling_fee_mode === 'separate_line' && (
                        <Badge variant="outline" className="rounded-full px-1.5 py-0 text-[10px] font-normal">
                          {isId ? 'Handling terpisah' : 'Separate handling'}
                        </Badge>
                      )}
                      {isHighlighted && (
                        <Badge
                          variant="outline"
                          className="rounded-full border-amber-400 bg-amber-100/80 px-1.5 py-0 text-[10px] font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                        >
                          {isAdded ? (isId ? 'Baru' : 'Added') : isId ? 'Berubah' : 'Changed'}
                        </Badge>
                      )}
                    </div>
                    {item.formula_text && (
                      <div className="mt-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {item.formula_text}
                      </div>
                    )}
                  </TableCell>

                  {/* Qty */}
                  <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                    {isEditingInline && canAdd ? (
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        className="ml-auto h-8 w-20 text-right text-xs"
                        value={quickEdit.qty}
                        onChange={(e) =>
                          setQuickEdit((q) => (q ? { ...q, qty: e.target.value } : q))
                        }
                      />
                    ) : (
                      <>
                        {formatQty(item.qty)}
                        {item.service_item?.unit && (
                          <div className="font-sans text-xs text-muted-foreground">
                            {item.service_item.unit}
                          </div>
                        )}
                      </>
                    )}
                  </TableCell>

                  {/* Unit Price */}
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {isEditingInline &&
                    canPrice &&
                    (item.service_item?.pricing_type ?? 'ad_hoc') !== 'cost_plus_percent' ? (
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        className="ml-auto h-8 w-24 text-right text-xs"
                        value={quickEdit.unitPrice}
                        onChange={(e) =>
                          setQuickEdit((q) => (q ? { ...q, unitPrice: e.target.value } : q))
                        }
                      />
                    ) : (
                      formatAmount(item.unit_price)
                    )}
                  </TableCell>

                  {/* Cost & Fee % (only with costs.view) */}
                  {canSeeCost && (
                    <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                      {isEditingInline &&
                      canPrice &&
                      item.service_item?.pricing_type === 'cost_plus_percent' ? (
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          className="ml-auto h-8 w-24 text-right text-xs"
                          value={quickEdit.cost}
                          onChange={(e) =>
                            setQuickEdit((q) => (q ? { ...q, cost: e.target.value } : q))
                          }
                        />
                      ) : (
                        <>
                          <div>{formatAmount(item.cost)}</div>
                          {item.fee_pct != null && (
                            <div className="text-[11px] text-muted-foreground">
                              +{formatAmount(item.fee_pct)}%
                            </div>
                          )}
                          {item.cost_original != null &&
                            item.cost_currency &&
                            item.cost_currency !== jobOrder.currency && (
                              <div className="text-[10px] text-muted-foreground">
                                {item.cost_currency} {formatAmount(item.cost_original)}
                                {item.exchange_rate ? ` / ${item.exchange_rate}` : ''}
                              </div>
                            )}
                        </>
                      )}
                    </TableCell>
                  )}

                  {/* Billing Amount */}
                  <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      {marked && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex text-amber-600 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-amber-400"
                              aria-label={
                                why
                                  ? t('jobSheet.overriddenWhy', { reason: why })
                                  : t('jobSheet.overridden')
                              }
                            >
                              <PencilLine className="size-4" aria-hidden />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
                            {why ?? t('jobSheet.overriddenNoReason')}
                          </TooltipContent>
                        </Tooltip>
                      )}
                      <span className="font-semibold">{formatAmount(item.billing_amount)}</span>
                    </span>
                  </TableCell>

                  {/* Lampiran + Quick Preview */}
                  <TableCell className="text-center">
                    {item.attachments.length === 0 && !canAttach ? (
                      '—'
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        {firstPreview && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 rounded-full"
                            title={isId ? 'Pratinjau lampiran' : 'Preview attachment'}
                            aria-label={`${isId ? 'Pratinjau' : 'Preview'} ${firstPreview.file_name}`}
                            onClick={() =>
                              setPreviewAttachment({
                                file: firstPreview,
                                description: item.description,
                              })
                            }
                          >
                            <Eye className="size-3.5" aria-hidden />
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 rounded-full px-2.5 font-mono text-xs tabular-nums"
                          aria-label={t('jobSheet.attachments.of', {
                            description: item.description,
                          })}
                          onClick={() => setAttachmentsFor(item.id)}
                        >
                          <Paperclip className="size-3" aria-hidden /> {item.attachments.length}
                        </Button>
                      </div>
                    )}
                  </TableCell>

                  {/* Aksi Baris / Simpan Inline Quick-Edit */}
                  <TableCell className="text-right">
                    {isEditingInline ? (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 rounded-full text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
                          aria-label={t('common.save')}
                          disabled={saveQuickEdit.isPending}
                          onClick={() => saveQuickEdit.mutate(item)}
                        >
                          <Check className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 rounded-full text-muted-foreground"
                          aria-label={t('common.cancel')}
                          onClick={() => setQuickEdit(null)}
                        >
                          <X className="size-4" />
                        </Button>
                      </div>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            aria-label={t('common.actions')}
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canEdit && (
                            <>
                              <DropdownMenuItem
                                onClick={() =>
                                  navigate(`/job-orders/${jobOrder.id}/items/${item.id}/edit`)
                                }
                              >
                                <Pencil className="mr-2 size-4" /> {t('common.edit')}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => startQuickEdit(item)}>
                                <PencilLine className="mr-2 size-4" />{' '}
                                {isId ? 'Ubah Cepat (Inline)' : 'Quick Inline Edit'}
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuItem onClick={() => setAttachmentsFor(item.id)}>
                            <Paperclip className="mr-2 size-4" /> {t('jobSheet.attachments.menu')}
                          </DropdownMenuItem>
                          {canAdd && (
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => setDeleteTarget(item)}
                            >
                              <Trash2 className="mr-2 size-4" /> {t('common.delete')}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {/* Mobile Stacked Card Layout */}
      <div className="space-y-3 md:hidden">
        {isLoading &&
          Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}
        {!isLoading && !isError && items.length === 0 && (
          <EmptyState
            icon={<ClipboardList />}
            title={t('common.noData')}
            description={t('jobSheet.noItems')}
          />
        )}
        {!isLoading &&
          !isError &&
          items.map((item, idx) => {
            const why = item.price_override_reason
            const marked =
              item.billing_overridden || (item.price_source === 'manual' && !!why)
            const hasDiscount = item.discount_pct != null && Number(item.discount_pct) > 0
            const isHighlighted = addedIds.has(item.id) || changedIds.has(item.id)
            const firstPreview = item.attachments.find((a) => a.can_download !== false) ?? null

            return (
              <div
                key={item.id}
                data-testid="job-sheet-mobile-card"
                className={`rounded-xl border border-border p-4 shadow-2xs ${
                  isHighlighted ? 'row-revision-changed' : 'bg-muted/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">#{idx + 1}</span>
                      <span className="font-semibold text-foreground">{item.description}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-mono">{formatDate(item.service_date)}</span>
                      {item.service_item && (
                        <span className="font-mono">· {item.service_item.code}</span>
                      )}
                      <Badge variant="outline" className="rounded-full px-1.5 py-0 font-normal">
                        {t(`jobSheet.source.${item.source}`)}
                      </Badge>
                      {item.crew_name && (
                        <Badge variant="secondary" className="rounded-full px-1.5 py-0 font-normal">
                          {t('invoices.crewTag', { name: item.crew_name })}
                        </Badge>
                      )}
                      {hasDiscount && (
                        <Badge variant="outline" className="rounded-full px-1.5 py-0 font-normal">
                          {t('invoices.discountPctTag', { pct: item.discount_pct })}
                        </Badge>
                      )}
                    </div>
                    {item.formula_text && (
                      <div className="mt-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {item.formula_text}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {canAdd && items.length > 1 && (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          disabled={idx === 0 || reorder.isPending}
                          aria-label={`Move row ${idx + 1} up`}
                          onClick={() => moveRow(idx, -1)}
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          disabled={idx === items.length - 1 || reorder.isPending}
                          aria-label={`Move row ${idx + 1} down`}
                          onClick={() => moveRow(idx, 1)}
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                      </>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="-mr-1.5 size-8 shrink-0 text-muted-foreground"
                          aria-label={t('common.actions')}
                        >
                          <MoreVertical className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canEdit && (
                          <DropdownMenuItem
                            onClick={() =>
                              navigate(`/job-orders/${jobOrder.id}/items/${item.id}/edit`)
                            }
                          >
                            <Pencil className="mr-2 size-4" /> {t('common.edit')}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={() => setAttachmentsFor(item.id)}>
                          <Paperclip className="mr-2 size-4" /> {t('jobSheet.attachments.menu')}
                        </DropdownMenuItem>
                        {canAdd && (
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 className="mr-2 size-4" /> {t('common.delete')}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                <div className="mt-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{t('jobSheet.col.category')}</span>
                    <span className="font-medium">{item.category?.name ?? '—'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{t('jobSheet.col.qty')}</span>
                    <span className="font-mono tabular-nums">
                      {formatQty(item.qty)}
                      {item.service_item?.unit ? ` ${item.service_item.unit}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{t('jobSheet.col.unitPrice')}</span>
                    <span className="font-mono tabular-nums">
                      {formatAmount(item.unit_price)}
                    </span>
                  </div>
                  {canSeeCost && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{t('jobSheet.col.cost')}</span>
                      <span className="text-right font-mono tabular-nums">
                        {formatAmount(item.cost)}
                        {item.cost_original != null &&
                          item.cost_currency &&
                          item.cost_currency !== jobOrder.currency && (
                            <span className="block text-[10px] text-muted-foreground">
                              {item.cost_currency} {formatAmount(item.cost_original)}
                              {item.exchange_rate ? ` / ${item.exchange_rate}` : ''}
                            </span>
                          )}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{t('jobSheet.col.billing')}</span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums">
                      {marked && <PencilLine className="size-3.5 text-amber-600 dark:text-amber-400" />}
                      {formatAmount(item.billing_amount)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={SOURCE_BADGE[item.price_source]}
                        className="rounded-full text-[11px]"
                      >
                        {t(`jobSheet.priceSource.${item.price_source}`)}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`rounded-full text-[11px] ${STATUS_CLASS[item.pricing_status]}`}
                      >
                        {t(`jobSheet.status.${item.pricing_status}`)}
                      </Badge>
                    </div>
                    {(item.attachments.length > 0 || canAttach) && (
                      <div className="inline-flex items-center gap-1">
                        {firstPreview && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 rounded-full"
                            onClick={() =>
                              setPreviewAttachment({
                                file: firstPreview,
                                description: item.description,
                              })
                            }
                          >
                            <Eye className="size-3.5" aria-hidden />
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 rounded-full px-2.5 font-mono text-xs tabular-nums"
                          onClick={() => setAttachmentsFor(item.id)}
                        >
                          <Paperclip className="size-3" aria-hidden /> {item.attachments.length}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
      </div>

      {/* Ringkasan Total Live Billing Sheet */}
      {meta && !isError && items.length > 0 && (
        <div
          className="flex flex-col items-end gap-1 rounded-xl border border-border/70 bg-muted/30 px-4 py-3 text-sm"
          data-testid="job-sheet-totals"
        >
          <div className="tabular-nums">
            <span className="text-muted-foreground">{t('jobSheet.totals.billing')}: </span>
            <span className="font-mono font-bold text-foreground">
              {jobOrder.currency} {formatAmount(meta.billing_total)}
            </span>
          </div>
          {canSeeCost && meta.cost_total !== undefined && (
            <div className="tabular-nums">
              <span className="text-muted-foreground">{t('jobSheet.totals.cost')}: </span>
              <span className="font-mono font-semibold text-foreground">
                {jobOrder.currency} {formatAmount(meta.cost_total)}
              </span>
            </div>
          )}
          {meta.awaiting_count > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('jobSheet.awaiting', { count: meta.awaiting_count })}
            </p>
          )}
        </div>
      )}

      {/* Dialog Tambah Massal Berdasarkan Kru */}
      <CrewBatchItemDialog
        open={crewBatchOpen}
        onOpenChange={setCrewBatchOpen}
        jobOrder={jobOrder}
        canPrice={canPrice}
        onCreated={refresh}
      />

      {/* Dialog Sinkronisasi 1-Klik ke Invoice */}
      <SyncBillingSheetDialog
        open={syncOpen}
        onOpenChange={setSyncOpen}
        jobOrder={jobOrder}
        invoices={billingData?.invoices ?? []}
        onSynced={refresh}
      />

      {/* Dialog Lampiran & Pratinjau */}
      <JobSheetAttachmentsDialog
        item={attachmentsItem}
        canAttach={canAttach}
        onClose={() => setAttachmentsFor(null)}
        onChanged={refresh}
      />

      <AttachmentPreviewDialog
        attachment={previewAttachment?.file ?? null}
        itemDescription={previewAttachment?.description}
        onClose={() => setPreviewAttachment(null)}
      />

      {/* Dialog Konfirmasi Hapus Item */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('jobSheet.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleteTarget?.description}</span> —{' '}
              {t('jobSheet.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
