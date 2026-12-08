/**
 * ============================================================================
 * @file JobSheetPanel.tsx
 * @description Panel daftar item pekerjaan & biaya (Job Sheet) untuk satu Job
 *              Order, mendukung visibilitas berbasis kapabilitas (`costs.view`,
 *              `jobitems.create`, `jobitems.price`, `attachments.manage`), tampilan
 *              tabel penuh di desktop serta kartu bertumpuk di mobile, plus
 *              informasi kru, rumus tarif maritim, diskon item, FX biaya, dan
 *              mode handling fee terpisah.
 *
 * ALUR KERJA (JOB SHEET FLOW):
 * 1. Memuat daftar item job sheet dan metadata total dari `GET /job-orders/{id}/items`.
 * 2. Merender tabel 10–12 kolom di desktop (`md:block`) dengan menu aksi sticky
 *    dan kartu bertumpuk di mobile (`md:hidden`) agar bebas gulir horizontal.
 * 3. Mengelola modal Tambah/Ubah Item (`JobSheetItemDialog`), modal Lampiran
 *    (`JobSheetAttachmentsDialog`), dan dialog konfirmasi hapus (`AlertDialog`).
 * 4. Menyegarkan query `job-order-items`, `job-orders`, dan `billing-summary`
 *    setiap kali terjadi perubahan item atau lampiran.
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  ClipboardList,
  MoreHorizontal,
  MoreVertical,
  Paperclip,
  Pencil,
  PencilLine,
  Plus,
  Trash2,
} from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatAmount, formatDate, formatQty } from '@/lib/format'
import { useCan } from '@/store/auth'
import type {
  JobOrder,
  JobOrderItem,
  JobSheetMeta,
  PriceSource,
  PricingStatus,
} from '@/types'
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
import JobSheetAttachmentsDialog from './JobSheetAttachmentsDialog'
import JobSheetItemDialog from './JobSheetItemDialog'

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

type DialogState = { mode: 'add' } | { mode: 'edit'; item: JobOrderItem } | null

// ============================================================================
// 2. KOMPONEN UTAMA (JOB SHEET PANEL)
// ============================================================================

/**
 * The job sheet of one job order: what the agency does or buys for the call,
 * one row per item, with its price and where the price came from.
 */
export default function JobSheetPanel({
  jobOrder,
}: {
  jobOrder: Pick<JobOrder, 'id' | 'currency' | 'status'>
}) {
  // --- A. State, Kapabilitas & Query Data ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const qc = useQueryClient()
  const canAdd = useCan('jobitems.create')
  const canPrice = useCan('jobitems.price')
  const canSeeCost = useCan('costs.view')
  const canAttach = useCan('attachments.manage')

  const [dialog, setDialog] = useState<DialogState>(null)
  const [deleteTarget, setDeleteTarget] = useState<JobOrderItem | null>(null)
  const [attachmentsFor, setAttachmentsFor] = useState<string | null>(null)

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
  const items = data?.data ?? []
  const meta = data?.meta

  // --- B. Refresh & Mutasi Hapus ---
  // A write changes the sheet, `items_count` on the job order (it fixes the currency) and what is left to bill, so refresh all three.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['job-order-items', jobOrder.id] })
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
    void qc.invalidateQueries({ queryKey: ['billing-summary', jobOrder.id] })
  }

  // [Tahap 2] Hapus item job sheet terpilih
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

  const canEdit = canAdd || canPrice
  const columns = 10 + (canSeeCost ? 2 : 0)
  const attachmentsItem = items.find((i) => i.id === attachmentsFor) ?? null

  // --- C. Render Panel Job Sheet ---
  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs"
      aria-labelledby="job-sheet-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="job-sheet-title" className="text-lg font-bold tracking-tight">
            {t('jobSheet.title')}
          </h2>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {t('jobSheet.subtitle', { currency: jobOrder.currency })}
          </p>
        </div>
        {canAdd && jobOrder.status !== 'lost' && (
          <Button
            onClick={() => setDialog({ mode: 'add' })}
            className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
          >
            <Plus className="mr-1.5 size-4" /> {t('jobSheet.addItem')}
          </Button>
        )}
      </div>

      {/* Desktop Full-Width Table */}
      <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
        {/* Twelve columns at most: tighter cell padding, and the row menu stays in view while the rest scrolls. */}
        <Table className="[&_td]:px-2.5 [&_th]:px-2.5">
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="whitespace-nowrap">{t('jobSheet.col.serviceDate')}</TableHead>
              <TableHead>{t('jobSheet.col.description')}</TableHead>
              <TableHead>{t('jobSheet.col.category')}</TableHead>
              <TableHead className="text-right">{t('jobSheet.col.qty')}</TableHead>
              <TableHead className="whitespace-nowrap text-right">
                {t('jobSheet.col.unitPrice')}
              </TableHead>
              {canSeeCost && (
                <TableHead className="text-right">{t('jobSheet.col.cost')}</TableHead>
              )}
              {canSeeCost && (
                <TableHead className="whitespace-nowrap text-right">
                  {t('jobSheet.col.fee')}
                </TableHead>
              )}
              <TableHead className="whitespace-nowrap text-right">
                {t('jobSheet.col.billing')}
              </TableHead>
              <TableHead className="whitespace-nowrap">{t('jobSheet.col.priceSource')}</TableHead>
              <TableHead>{t('jobSheet.col.status')}</TableHead>
              <TableHead className="text-center">{t('jobSheet.col.files')}</TableHead>
              <TableHead className="sticky right-0 w-10 bg-muted/50" />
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
            {items.map((item) => {
              const why = item.price_override_reason
              const marked =
                item.billing_overridden || (item.price_source === 'manual' && !!why)
              const hasDiscount = item.discount_pct != null && Number(item.discount_pct) > 0
              return (
                <TableRow key={item.id} data-testid="job-sheet-row">
                  <TableCell className="whitespace-nowrap font-mono text-xs">
                    {formatDate(item.service_date)}
                  </TableCell>
                  <TableCell className="min-w-48 max-w-80">
                    <div className="font-medium">{item.description}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {item.service_item && (
                        <span className="font-mono">{item.service_item.code}</span>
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
                      {item.handling_fee_mode === 'separate_line' && (
                        <Badge variant="outline" className="rounded-full px-1.5 py-0 font-normal">
                          {isId ? 'Handling terpisah' : 'Separate handling'}
                        </Badge>
                      )}
                    </div>
                    {item.formula_text && (
                      <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                        {item.formula_text}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{item.category?.name ?? '—'}</TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                    {formatQty(item.qty)}
                    {item.service_item?.unit && (
                      <div className="font-sans text-xs text-muted-foreground">
                        {item.service_item.unit}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {formatAmount(item.unit_price)}
                  </TableCell>
                  {canSeeCost && (
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      <div>{formatAmount(item.cost)}</div>
                      {item.cost_original != null &&
                        item.cost_currency &&
                        item.cost_currency !== jobOrder.currency && (
                          <div className="text-[10px] text-muted-foreground">
                            {item.cost_currency} {formatAmount(item.cost_original)}
                            {item.exchange_rate ? ` / ${item.exchange_rate}` : ''}
                          </div>
                        )}
                    </TableCell>
                  )}
                  {canSeeCost && (
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      {item.fee_pct == null ? '—' : `${formatAmount(item.fee_pct)}%`}
                    </TableCell>
                  )}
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
                  <TableCell>
                    <Badge
                      variant={SOURCE_BADGE[item.price_source]}
                      className="rounded-full text-[11px]"
                    >
                      {t(`jobSheet.priceSource.${item.price_source}`)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={`rounded-full text-[11px] ${STATUS_CLASS[item.pricing_status]}`}
                    >
                      {t(`jobSheet.status.${item.pricing_status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    {item.attachments.length === 0 && !canAttach ? (
                      '—'
                    ) : (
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
                    )}
                  </TableCell>
                  <TableCell className="sticky right-0 bg-card">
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
                          <DropdownMenuItem
                            onClick={() => setDialog({ mode: 'edit', item })}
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
          items.map((item) => {
            const why = item.price_override_reason
            const marked =
              item.billing_overridden || (item.price_source === 'manual' && !!why)
            const hasDiscount = item.discount_pct != null && Number(item.discount_pct) > 0
            return (
              <div
                key={item.id}
                data-testid="job-sheet-mobile-card"
                className="rounded-xl border border-border bg-muted/20 p-4 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-foreground">{item.description}</div>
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
                      <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                        {item.formula_text}
                      </div>
                    )}
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="-mr-1.5 -mt-1 size-8 shrink-0 text-muted-foreground"
                        aria-label={t('common.actions')}
                      >
                        <MoreVertical className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canEdit && (
                        <DropdownMenuItem onClick={() => setDialog({ mode: 'edit', item })}>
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
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 rounded-full px-2.5 font-mono text-xs tabular-nums"
                        onClick={() => setAttachmentsFor(item.id)}
                      >
                        <Paperclip className="size-3" aria-hidden /> {item.attachments.length}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
      </div>

      {/* Ringkasan Total Job Sheet */}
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

      {dialog && (
        <JobSheetItemDialog
          jobOrder={jobOrder}
          item={dialog.mode === 'edit' ? dialog.item : null}
          canAdd={canAdd}
          canPrice={canPrice}
          canSeeCost={canSeeCost}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null)
            refresh()
          }}
        />
      )}

      <JobSheetAttachmentsDialog
        item={attachmentsItem}
        canAttach={canAttach}
        onClose={() => setAttachmentsFor(null)}
        onChanged={refresh}
      />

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
