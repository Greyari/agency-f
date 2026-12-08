/**
 * ============================================================================
 * @file JobOrderBillingCard.tsx
 * @description Kartu ringkasan penagihan Job Order per kategori serta daftar
 *              invoice terkait, lengkap dengan tombol pembuka Invoice Builder.
 *
 * ALUR KERJA (BILLING SUMMARY FLOW):
 * 1. Memeriksa kapabilitas `invoices.manage` dan `costs.view`, serta membaca
 *    flag `?newInvoice=1` bila diarahkan dari papan Job Order.
 * 2. Mengambil ringkasan dari `GET /job-orders/{id}/billing-summary`.
 * 3. Merender metrik total tagihan/pendapatan/biaya/laba, rincian kategori
 *    (tabel penuh di desktop & kartu bertumpuk di mobile), serta daftar invoice.
 * ============================================================================
 */

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ReceiptText } from 'lucide-react'
import { api } from '@/api/client'
import { formatCurrencyAmount, formatDate } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { useCan } from '@/store/auth'
import type { BillingSummary, JobOrder } from '@/types'
import BillingStatusBadge from '@/components/BillingStatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import InvoiceBuilderDialog from '../invoices/InvoiceBuilderDialog'

// ============================================================================
// 1. SUB-KOMPONEN METRIK (FIGURE HELPER)
// ============================================================================

/** Menampilkan satu angka metrik penagihan dalam kartu ringkasan. */
function Figure({
  label,
  value,
  strong,
}: {
  label: string
  value: string
  strong?: boolean
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={`break-words font-mono text-sm tabular-nums ${
          strong ? 'font-bold text-foreground' : 'font-medium text-foreground/90'
        }`}
      >
        {value}
      </dd>
    </div>
  )
}

// ============================================================================
// 2. KOMPONEN UTAMA (JOB ORDER BILLING CARD)
// ============================================================================

/**
 * What has been billed on this job order, per category, and the invoices raised
 * from its job sheet. Everyone who can open the job order reads it; cost and
 * profit appear only for a role that holds `costs.view`.
 */
export default function JobOrderBillingCard({
  jobOrder,
}: {
  jobOrder: Pick<JobOrder, 'id' | 'currency' | 'status'>
}) {
  // --- A. Kapabilitas, Flag URL & Query Summary ---
  const { t } = useTranslation()
  const canCreate = useCan('invoices.manage')
  const canSeeCost = useCan('costs.view')
  const [params, setParams] = useSearchParams()
  const canStart = canCreate && jobOrder.status !== 'lost'

  // The board's "Create invoice" arrives with ?newInvoice=1: open the builder once, then drop the flag so a reload does not reopen it.
  const [builderOpen, setBuilderOpen] = useState(
    () => canStart && params.get('newInvoice') === '1',
  )
  useEffect(() => {
    if (params.has('newInvoice')) setParams({}, { replace: true })
    // Once, on arrival: the flag is consumed by the lazy state above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // [Tahap 1] Muat ringkasan penagihan job order dari API
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['billing-summary', jobOrder.id],
    queryFn: async () =>
      (await api.get<{ data: BillingSummary }>(`/job-orders/${jobOrder.id}/billing-summary`))
        .data.data,
  })

  const currency = data?.currency ?? jobOrder.currency
  const money = (value?: string) => formatCurrencyAmount(currency, value)
  const categoryColumns = 4 + (canSeeCost ? 2 : 0)

  // --- B. Render Ringkasan Penagihan ---
  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs"
      aria-labelledby="billing-title"
      data-testid="billing-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="billing-title" className="text-lg font-bold tracking-tight">
            {t('billing.title')}
          </h2>
          <BillingStatusBadge status={data?.billing_status} />
        </div>
        {canStart && (
          <Button
            onClick={() => setBuilderOpen(true)}
            className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
          >
            <ReceiptText className="mr-1.5 size-4" /> {t('board.createInvoice')}
          </Button>
        )}
      </div>

      {isLoading && (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      )}

      {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}

      {data && (
        <>
          <dl
            className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-border/70 bg-muted/30 p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7"
            data-testid="billing-totals"
          >
            <Figure label={t('billing.totals.billing')} value={money(data.totals.billing)} />
            <Figure label={t('billing.totals.billed')} value={money(data.totals.billed)} />
            <Figure label={t('billing.totals.unbilled')} value={money(data.totals.unbilled)} />
            <Figure
              label={t('billing.totals.revenue')}
              value={money(data.totals.revenue)}
              strong
            />
            <Figure label={t('billing.totals.paid')} value={money(data.totals.paid)} />
            {canSeeCost && data.totals.cost !== undefined && (
              <Figure label={t('billing.totals.cost')} value={money(data.totals.cost)} />
            )}
            {canSeeCost && data.totals.profit !== undefined && (
              <Figure
                label={t('billing.totals.profit')}
                value={money(data.totals.profit)}
                strong
              />
            )}
          </dl>

          {/* Desktop Table Kategori Penagihan */}
          <div
            className="hidden overflow-x-auto rounded-xl border border-border md:block"
            data-testid="billing-categories"
          >
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead>{t('billing.col.category')}</TableHead>
                  <TableHead className="text-right">{t('billing.col.billing')}</TableHead>
                  <TableHead className="text-right">{t('billing.col.revenue')}</TableHead>
                  <TableHead className="text-right">{t('billing.col.unbilled')}</TableHead>
                  {canSeeCost && (
                    <TableHead className="text-right">{t('billing.col.cost')}</TableHead>
                  )}
                  {canSeeCost && (
                    <TableHead className="text-right">{t('billing.col.profit')}</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.categories.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={categoryColumns}
                      className="py-6 text-center text-muted-foreground"
                    >
                      {t('billing.noCategories')}
                    </TableCell>
                  </TableRow>
                )}
                {data.categories.map((row) => (
                  <TableRow
                    key={row.category_id ?? 'discount'}
                    data-testid="billing-category"
                    data-discount={row.is_discount || undefined}
                  >
                    {/* The flag, not the name, says it is the discount row: a real category could be called Discount. */}
                    <TableCell className="font-medium">
                      {row.is_discount ? t('invoices.discount') : row.name}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      {row.is_discount ? '—' : money(row.billing)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      {money(row.revenue)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      {row.is_discount ? '—' : money(row.unbilled)}
                    </TableCell>
                    {canSeeCost && (
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {money(row.cost)}
                      </TableCell>
                    )}
                    {canSeeCost && (
                      <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                        {money(row.profit)}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Stacked Cards Kategori Penagihan */}
          <div className="space-y-2.5 md:hidden">
            {data.categories.length === 0 ? (
              <div className="rounded-xl border border-border py-6 text-center text-sm text-muted-foreground">
                {t('billing.noCategories')}
              </div>
            ) : (
              data.categories.map((row) => (
                <div
                  key={row.category_id ?? 'discount'}
                  data-testid="billing-category-mobile"
                  className="space-y-2 rounded-xl border border-border bg-muted/20 p-3.5 text-xs"
                >
                  <div className="font-semibold text-foreground">
                    {row.is_discount ? t('invoices.discount') : row.name}
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">{t('billing.col.billing')}</span>
                      <span className="font-mono tabular-nums">
                        {row.is_discount ? '—' : money(row.billing)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">{t('billing.col.revenue')}</span>
                      <span className="font-mono tabular-nums">{money(row.revenue)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">{t('billing.col.unbilled')}</span>
                      <span className="font-mono tabular-nums">
                        {row.is_discount ? '—' : money(row.unbilled)}
                      </span>
                    </div>
                    {canSeeCost && (
                      <>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{t('billing.col.cost')}</span>
                          <span className="font-mono tabular-nums">{money(row.cost)}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{t('billing.col.profit')}</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {money(row.profit)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {data.awaiting_count > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('billing.awaiting', { count: data.awaiting_count })}
            </p>
          )}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('billing.invoices')}</h3>
            {data.invoices.length === 0 ? (
              <EmptyState
                icon={<ReceiptText />}
                title={t('common.noData')}
                description={t('billing.noInvoices')}
              />
            ) : (
              <ul
                className="divide-y divide-border rounded-xl border border-border"
                data-testid="billing-invoices"
              >
                {data.invoices.map((inv) => (
                  <li
                    key={inv.id}
                    className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3.5 py-2.5 text-sm ${
                      inv.status === 'void' ? 'text-muted-foreground' : ''
                    }`}
                  >
                    <Link
                      to={`/invoices/${inv.id}`}
                      className="font-mono text-xs font-semibold text-gold-text underline-offset-2 hover:underline"
                    >
                      {inv.display_number ?? t('invoices.draftShort')}
                    </Link>
                    <span>{t(`invoices.${inv.type}`)}</span>
                    <Badge
                      variant={invoiceStatusVariant[inv.status]}
                      className="rounded-full text-[11px]"
                    >
                      {t(`invoices.${inv.status}`)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(inv.invoice_date)}
                    </span>
                    <span className="ml-auto font-mono text-xs font-semibold tabular-nums">
                      {money(inv.total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <InvoiceBuilderDialog
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        jobOrderId={jobOrder.id}
      />
    </section>
  )
}
