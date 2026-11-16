import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatAmount, formatDate, formatQty } from '@/lib/format'
import { useCan } from '@/store/auth'
import type { JobOrder, JobOrderItem, JobSheetMeta, PriceSource, PricingStatus } from '@/types'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { ClipboardList, MoreHorizontal, Paperclip, Pencil, PencilLine, Plus, Trash2 } from 'lucide-react'
import JobSheetItemDialog from './JobSheetItemDialog'
import JobSheetAttachmentsDialog from './JobSheetAttachmentsDialog'

const SOURCE_BADGE: Record<PriceSource, 'default' | 'secondary' | 'outline'> = {
  client_price: 'default', general_price: 'secondary', manual: 'outline',
}

const STATUS_CLASS: Record<PricingStatus, string> = {
  awaiting_cost: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  awaiting_price: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  ready: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
}

type DialogState = { mode: 'add' } | { mode: 'edit'; item: JobOrderItem } | null

/**
 * The job sheet of one job order: what the agency does or buys for the call, one row per item, with its price and where
 * the price came from. What a role sees and may do follows its capabilities: the cost and fee columns need `costs.view`,
 * adding and deleting `jobitems.create`, prices `jobitems.price`, files `attachments.manage`. The API leaves cost and
 * fee out of its answer for everyone else, so hiding the columns here is only the visible half.
 */
export default function JobSheetPanel({ jobOrder }: { jobOrder: Pick<JobOrder, 'id' | 'currency' | 'status'> }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const canAdd = useCan('jobitems.create')
  const canPrice = useCan('jobitems.price')
  const canSeeCost = useCan('costs.view')
  const canAttach = useCan('attachments.manage')

  const [dialog, setDialog] = useState<DialogState>(null)
  const [deleteTarget, setDeleteTarget] = useState<JobOrderItem | null>(null)
  const [attachmentsFor, setAttachmentsFor] = useState<string | null>(null)

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['job-order-items', jobOrder.id],
    queryFn: async () => (await api.get<{ data: JobOrderItem[]; meta: JobSheetMeta }>(`/job-orders/${jobOrder.id}/items`)).data,
  })
  const items = data?.data ?? []
  const meta = data?.meta

  // A write changes the sheet, `items_count` on the job order (it fixes the currency) and what is left to bill, so refresh all three.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['job-order-items', jobOrder.id] })
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
    void qc.invalidateQueries({ queryKey: ['billing-summary', jobOrder.id] })
  }

  const remove = useMutation({
    mutationFn: (item: JobOrderItem) => api.delete(`/job-order-items/${item.id}`),
    onSuccess: () => { toast.success(t('common.deleted')); setDeleteTarget(null); refresh() },
    onError: (e) => { toast.error(getErrorMessage(e, t('common.error'))); setDeleteTarget(null) },
  })

  const canEdit = canAdd || canPrice
  const columns = 10 + (canSeeCost ? 2 : 0)
  const attachmentsItem = items.find((i) => i.id === attachmentsFor) ?? null

  return (
    <section className="space-y-3" aria-labelledby="job-sheet-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="job-sheet-title" className="text-lg font-semibold">{t('jobSheet.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('jobSheet.subtitle', { currency: jobOrder.currency })}</p>
        </div>
        {canAdd && jobOrder.status !== 'lost' && (
          <Button onClick={() => setDialog({ mode: 'add' })}><Plus className="mr-1 size-4" /> {t('jobSheet.addItem')}</Button>
        )}
      </div>

      <div className="rounded-md border">
        {/* Twelve columns at most: tighter cell padding, and the row menu stays in view while the rest scrolls. */}
        <Table className="[&_td]:px-2.5 [&_th]:px-2.5">
          <TableHeader>
            <TableRow>
              <TableHead className="whitespace-nowrap">{t('jobSheet.col.serviceDate')}</TableHead>
              <TableHead>{t('jobSheet.col.description')}</TableHead>
              <TableHead>{t('jobSheet.col.category')}</TableHead>
              <TableHead className="text-right">{t('jobSheet.col.qty')}</TableHead>
              <TableHead className="text-right whitespace-nowrap">{t('jobSheet.col.unitPrice')}</TableHead>
              {canSeeCost && <TableHead className="text-right">{t('jobSheet.col.cost')}</TableHead>}
              {canSeeCost && <TableHead className="text-right whitespace-nowrap">{t('jobSheet.col.fee')}</TableHead>}
              <TableHead className="text-right whitespace-nowrap">{t('jobSheet.col.billing')}</TableHead>
              <TableHead className="whitespace-nowrap">{t('jobSheet.col.priceSource')}</TableHead>
              <TableHead>{t('jobSheet.col.status')}</TableHead>
              <TableHead className="text-center">{t('jobSheet.col.files')}</TableHead>
              <TableHead className="sticky right-0 w-10 bg-background" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={columns} className="py-4"><Skeleton className="h-6 w-full" /></TableCell>
                </TableRow>
              ))
            )}
            {isError && !isLoading && (
              <TableRow><TableCell colSpan={columns}><QueryError onRetry={() => void refetch()} /></TableCell></TableRow>
            )}
            {!isLoading && !isError && items.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns} className="h-48">
                  <EmptyState icon={<ClipboardList />} title={t('common.noData')} description={t('jobSheet.noItems')} />
                </TableCell>
              </TableRow>
            )}
            {items.map((item) => {
              const why = item.price_override_reason
              const marked = item.billing_overridden || (item.price_source === 'manual' && !!why)
              return (
                <TableRow key={item.id} data-testid="job-sheet-row">
                  <TableCell className="whitespace-nowrap">{formatDate(item.service_date)}</TableCell>
                  <TableCell className="min-w-48 max-w-72">
                    <div className="font-medium">{item.description}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {item.service_item && <span className="font-mono">{item.service_item.code}</span>}
                      <Badge variant="outline" className="px-1.5 py-0 font-normal">{t(`jobSheet.source.${item.source}`)}</Badge>
                    </div>
                  </TableCell>
                  <TableCell>{item.category?.name ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums whitespace-nowrap">
                    {formatQty(item.qty)}
                    {item.service_item?.unit && <div className="text-xs text-muted-foreground">{item.service_item.unit}</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatAmount(item.unit_price)}</TableCell>
                  {canSeeCost && <TableCell className="text-right tabular-nums">{formatAmount(item.cost)}</TableCell>}
                  {canSeeCost && (
                    <TableCell className="text-right tabular-nums">{item.fee_pct == null ? '—' : `${formatAmount(item.fee_pct)}%`}</TableCell>
                  )}
                  <TableCell className="text-right tabular-nums whitespace-nowrap">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      {marked && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex text-amber-600 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-amber-400"
                              aria-label={why ? t('jobSheet.overriddenWhy', { reason: why }) : t('jobSheet.overridden')}
                            >
                              <PencilLine className="size-4" aria-hidden />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">{why ?? t('jobSheet.overriddenNoReason')}</TooltipContent>
                        </Tooltip>
                      )}
                      <span className="font-medium">{formatAmount(item.billing_amount)}</span>
                    </span>
                  </TableCell>
                  <TableCell><Badge variant={SOURCE_BADGE[item.price_source]}>{t(`jobSheet.priceSource.${item.price_source}`)}</Badge></TableCell>
                  <TableCell>
                    <Badge variant="outline" className={STATUS_CLASS[item.pricing_status]}>{t(`jobSheet.status.${item.pricing_status}`)}</Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    {item.attachments.length === 0 && !canAttach ? '—' : (
                      <Button
                        variant="outline" size="sm" className="h-7 gap-1 px-2 tabular-nums"
                        aria-label={t('jobSheet.attachments.of', { description: item.description })}
                        onClick={() => setAttachmentsFor(item.id)}
                      >
                        <Paperclip className="size-3" aria-hidden /> {item.attachments.length}
                      </Button>
                    )}
                  </TableCell>
                  <TableCell className="sticky right-0 bg-background">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={t('common.actions')}><MoreHorizontal className="size-4" /></Button>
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
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteTarget(item)}>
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

      {meta && !isError && items.length > 0 && (
        <div className="flex flex-col items-end gap-1 text-sm" data-testid="job-sheet-totals">
          <div className="tabular-nums">
            <span className="text-muted-foreground">{t('jobSheet.totals.billing')}: </span>
            <span className="font-semibold">{jobOrder.currency} {formatAmount(meta.billing_total)}</span>
          </div>
          {canSeeCost && meta.cost_total !== undefined && (
            <div className="tabular-nums">
              <span className="text-muted-foreground">{t('jobSheet.totals.cost')}: </span>
              <span className="font-semibold">{jobOrder.currency} {formatAmount(meta.cost_total)}</span>
            </div>
          )}
          {meta.awaiting_count > 0 && (
            <p className="text-xs text-muted-foreground">{t('jobSheet.awaiting', { count: meta.awaiting_count })}</p>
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
          onSaved={() => { setDialog(null); refresh() }}
        />
      )}

      <JobSheetAttachmentsDialog
        item={attachmentsItem}
        canAttach={canAttach}
        onClose={() => setAttachmentsFor(null)}
        onChanged={refresh}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('jobSheet.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleteTarget?.description}</span> — {t('jobSheet.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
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
