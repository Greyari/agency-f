import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import axios from 'axios'
import { api } from '@/api/client'
import { formatDate, formatDateTime } from '@/lib/format'
import { picNames } from '@/lib/jobOrders'
import type { JobOrder } from '@/types'
import { Badge } from '@/components/ui/badge'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import NotFoundPage from '@/pages/errors/NotFoundPage'
import JobSheetPanel from './JobSheetPanel'
import JobOrderBillingCard from './JobOrderBillingCard'
import { ArrowLeft } from 'lucide-react'

const STATUS_VARIANT: Record<JobOrder['status'], 'default' | 'secondary' | 'outline' | 'destructive'> = {
  enquiry: 'outline', ongoing: 'default', departed: 'secondary', lost: 'destructive',
}

const isNotFound = (error: unknown) => axios.isAxiosError(error) && error.response?.status === 404

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium">{children}</dd>
    </div>
  )
}

/** One job order, its job sheet and what has been billed on it. Reached from the board; every signed-in role reads it, the panels decide what each may do. */
export default function JobOrderDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams<{ id: string }>()

  const { data: jobOrder, isLoading, isError, error, refetch } = useQuery({
    // Under 'job-orders' on purpose: invalidating that prefix after a write refreshes the board and this header together.
    queryKey: ['job-orders', 'detail', id],
    queryFn: async () => (await api.get<{ data: JobOrder }>(`/job-orders/${id}`)).data.data,
    // A missing or malformed id answers 404 for good: do not retry it.
    retry: (count, e) => !isNotFound(e) && count < 1,
  })

  if (isError && isNotFound(error)) return <NotFoundPage />

  const back = jobOrder ? `/job-orders?status=${jobOrder.status}` : '/job-orders'

  return (
    <div className="space-y-6">
      <Link to={back} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {t('jobSheet.back')}
      </Link>

      {isLoading && (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-8 w-80" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
      {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}

      {jobOrder && (
        <>
          <header className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold">
                <span className="mr-2 font-mono text-lg text-muted-foreground">{jobOrder.jo_number}</span>
                {jobOrder.vessel_name}
                {jobOrder.vessel?.flag && <span className="ml-2 text-sm font-normal text-muted-foreground">({jobOrder.vessel.flag})</span>}
              </h1>
              <Badge variant={STATUS_VARIANT[jobOrder.status]}>{t(`board.${jobOrder.status}`)}</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-md border p-4 sm:grid-cols-3 lg:grid-cols-4">
              <Fact label={t('board.client')}>{jobOrder.owner_name ?? '—'}</Fact>
              <Fact label={t('board.location')}>{jobOrder.location ?? '—'}</Fact>
              <Fact label={t('board.pic')}>{picNames(jobOrder)}</Fact>
              <Fact label={t('board.currency')}>{jobOrder.currency}</Fact>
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
