/**
 * ============================================================================
 * @file JobOrderDetailPage.tsx
 * @description Halaman rincian satu Job Order yang memuat ringkasan kapal
 *              utama & tongkang (`secondary_vessel`), `call_type`, `subject`,
 *              panel lembaran kerja (`JobSheetPanel`), dan kartu ringkasan
 *              penagihan (`JobOrderBillingCard`).
 *
 * ALUR KERJA (JOB ORDER DETAIL FLOW):
 * 1. Mengambil data Job Order berdasarkan parameter rute `:id` via `GET /job-orders/{id}`.
 * 2. Jika server menjawab 404, langsung merender `<NotFoundPage />` tanpa retry.
 * 3. Merender header informasi kapal dalam kartu `rounded-2xl` serta dua panel
 *    utama (`JobSheetPanel` dan `JobOrderBillingCard`).
 * ============================================================================
 */

import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import { ArrowLeft } from 'lucide-react'
import { api } from '@/api/client'
import { formatDate, formatDateTime } from '@/lib/format'
import { picNames } from '@/lib/jobOrders'
import type { CallType, JobOrder } from '@/types'
import { Badge } from '@/components/ui/badge'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import NotFoundPage from '@/pages/errors/NotFoundPage'
import JobOrderBillingCard from './JobOrderBillingCard'
import JobSheetPanel from './JobSheetPanel'

// ============================================================================
// 1. KONSTANTA & SUB-KOMPONEN (CONSTANTS & HELPERS)
// ============================================================================

const STATUS_VARIANT: Record<
  JobOrder['status'],
  'default' | 'secondary' | 'outline' | 'destructive'
> = {
  enquiry: 'outline',
  ongoing: 'default',
  departed: 'secondary',
  lost: 'destructive',
}

const CALL_TYPE_LABELS: Record<CallType, string> = {
  in: 'In',
  out: 'Out',
  in_out: 'In & Out',
  shifting: 'Shifting',
}

const isNotFound = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 404

/** Menampilkan pasangan label dan nilai ringkas pada header detail kapal. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium text-foreground">{children}</dd>
    </div>
  )
}

// ============================================================================
// 2. KOMPONEN UTAMA (JOB ORDER DETAIL PAGE)
// ============================================================================

/**
 * One job order, its job sheet and what has been billed on it. Reached from the
 * board; every signed-in role reads it, the panels decide what each may do.
 */
export default function JobOrderDetailPage() {
  // --- A. Parameter & Pengambilan Data ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const { id = '' } = useParams<{ id: string }>()

  // [Tahap 1] Muat detail Job Order dari API
  const {
    data: jobOrder,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    // Under 'job-orders' on purpose: invalidating that prefix after a write refreshes the board and this header together.
    queryKey: ['job-orders', 'detail', id],
    queryFn: async () => (await api.get<{ data: JobOrder }>(`/job-orders/${id}`)).data.data,
    // A missing or malformed id answers 404 for good: do not retry it.
    retry: (count, e) => !isNotFound(e) && count < 1,
  })

  // [Tahap 2] Tangani 404 secara langsung
  if (isError && isNotFound(error)) return <NotFoundPage />

  const back = jobOrder ? `/job-orders?status=${jobOrder.status}` : '/job-orders'

  // --- B. Render Antarmuka ---
  return (
    <div className="space-y-6">
      <Link
        to={back}
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-2xs transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden /> {t('jobSheet.back')}
      </Link>

      {isLoading && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5" aria-busy="true">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      )}

      {isError && !isLoading && (
        <div className="rounded-2xl border border-destructive/30 bg-card p-4 shadow-2xs">
          <QueryError onRetry={() => void refetch()} />
        </div>
      )}

      {jobOrder && (
        <>
          <header className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                <span className="mr-2 inline-block rounded-full border border-gold-300/70 bg-gold-100 px-2.5 py-0.5 font-mono text-sm font-semibold text-gold-text dark:border-gold-700/50 dark:bg-gold-900/30">
                  {jobOrder.jo_number}
                </span>
                {jobOrder.vessel_name}
                {jobOrder.vessel?.flag && (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    ({jobOrder.vessel.flag})
                  </span>
                )}
              </h1>
              <Badge
                variant={STATUS_VARIANT[jobOrder.status]}
                className="rounded-full px-3 py-0.5 text-xs font-semibold"
              >
                {t(`board.${jobOrder.status}`)}
              </Badge>
              {jobOrder.call_type && (
                <Badge
                  variant="outline"
                  className="rounded-full px-3 py-0.5 text-xs font-medium"
                >
                  {CALL_TYPE_LABELS[jobOrder.call_type]}
                </Badge>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-border/70 bg-muted/30 p-4 sm:grid-cols-3 lg:grid-cols-5">
              <Fact label={t('board.client')}>{jobOrder.owner_name ?? '—'}</Fact>
              <Fact label={t('invoices.subject')}>{jobOrder.subject ?? '—'}</Fact>
              <Fact label={isId ? 'Tongkang / Kapal Kedua' : 'Towed Barge'}>
                {jobOrder.secondary_vessel_name
                  ? `${jobOrder.secondary_vessel_name}${
                      jobOrder.secondary_vessel?.grt
                        ? ` (GRT ${jobOrder.secondary_vessel.grt})`
                        : ''
                    }`
                  : '—'}
              </Fact>
              <Fact label={t('board.location')}>{jobOrder.location ?? '—'}</Fact>
              <Fact label={t('board.pic')}>{picNames(jobOrder)}</Fact>
              <Fact label={t('board.currency')}>
                <span className="font-mono font-semibold text-gold-text">
                  {jobOrder.currency}
                </span>
              </Fact>
              <Fact label={t('board.eta')}>{formatDate(jobOrder.eta)}</Fact>
              <Fact label={t('board.etd')}>{formatDate(jobOrder.etd)}</Fact>
              <Fact label={t('board.ata')}>{formatDateTime(jobOrder.ata)}</Fact>
              <Fact label={t('board.atd')}>{formatDateTime(jobOrder.atd)}</Fact>
            </dl>
          </header>

          <JobSheetPanel jobOrder={jobOrder} />

          <JobOrderBillingCard jobOrder={jobOrder} />
        </>
      )}
    </div>
  )
}
