/**
 * ============================================================================
 * @file JobOrderDetailPage.tsx
 * @description Halaman rincian satu Job Order yang terstruktur dengan
 *              `<PageHeader>` breadcrumb, strip KPI ringkas, serta 3 tab utama:
 *              1. Overview & Follow-ups (detail kapal, transisi status, tindak lanjut)
 *              2. Job Sheet (N) (`JobSheetPanel`)
 *              3. Invoices & Billing (N) (`JobOrderBillingCard`)
 *
 * ALUR KERJA (JOB ORDER DETAIL FLOW):
 * 1. Mengambil data Job Order via `GET /job-orders/{id}` (bila 404 -> `<NotFoundPage />`),
 *    serta jumlah item job sheet dan ringkasan penagihan untuk badge tab & strip KPI.
 * 2. Merender `<PageHeader>` dengan breadcrumb `Job Orders > {jo_number}` serta
 *    tombol Edit (`/job-orders/:id/edit`) dan Create Invoice (`/invoices/new?jobOrderId=:id`).
 * 3. Mengelola navigasi tab (`?tab=overview|sheet|billing`), catatan tindak lanjut
 *    (`POST /job-orders/{id}/follow-ups`), transisi status, dan hapus job order.
 * ============================================================================
 */

import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import { toast } from 'sonner'
import {
  Anchor,
  ClipboardList,
  MessageSquarePlus,
  Pencil,
  ReceiptText,
  Ship as ShipIcon,
  Trash2,
  XCircle,
} from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatAmount, formatDate, formatDateTime } from '@/lib/format'
import { picNames } from '@/lib/jobOrders'
import { useCan } from '@/store/auth'
import type {
  BillingSummary,
  CallType,
  JobOrder,
  JobOrderItem,
  JobSheetMeta,
} from '@/types'
import BillingStatusBadge from '@/components/BillingStatusBadge'
import PageHeader from '@/components/PageHeader'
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
import { Input } from '@/components/ui/input'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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

type DetailTab = 'overview' | 'sheet' | 'billing'

const isNotFound = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 404

/** Menampilkan pasangan label dan nilai ringkas pada tab Overview. */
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
 * Halaman detail Job Order dengan breadcrumb, strip ringkasan KPI, dan 3 tab terorganisir.
 */
export default function JobOrderDetailPage() {
  // --- A. Parameter, Kapabilitas & Pengambilan Data ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const { id = '' } = useParams<{ id: string }>()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const canWrite = useCan('joborders.manage')
  const canInvoice = useCan('invoices.manage')
  const canDelete = useCan('joborders.delete')

  const initialTabParam = params.get('tab')
  const defaultTab: DetailTab =
    params.get('newInvoice') === '1' || initialTabParam === 'billing'
      ? 'billing'
      : initialTabParam === 'sheet'
        ? 'sheet'
        : 'overview'

  const [activeTab, setActiveTab] = useState<DetailTab>(defaultTab)
  const [followUpNote, setFollowUpNote] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  // [Tahap 1] Muat detail Job Order dari API
  const {
    data: jobOrder,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['job-orders', 'detail', id],
    queryFn: async () => (await api.get<{ data: JobOrder }>(`/job-orders/${id}`)).data.data,
    retry: (count, e) => !isNotFound(e) && count < 1,
  })

  // [Tahap 2] Muat jumlah item job sheet & ringkasan billing agar label tab & KPI strip selalu akurat
  const { data: sheetData } = useQuery({
    queryKey: ['job-order-items', id],
    enabled: Boolean(jobOrder),
    queryFn: async () =>
      (
        await api.get<{ data: JobOrderItem[]; meta: JobSheetMeta }>(
          `/job-orders/${id}/items`,
        )
      ).data,
  })

  const { data: billingData } = useQuery({
    queryKey: ['billing-summary', id],
    enabled: Boolean(jobOrder),
    queryFn: async () =>
      (await api.get<{ data: BillingSummary }>(`/job-orders/${id}/billing-summary`))
        .data.data,
  })

  // --- B. Mutasi Follow-up, Status & Hapus ---
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const addFollowUp = useMutation({
    mutationFn: () =>
      api.post(`/job-orders/${id}/follow-ups`, {
        date: new Date().toISOString().slice(0, 10),
        note: followUpNote,
      }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      setFollowUpNote('')
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const setCallStatus = useMutation({
    mutationFn: (next: string) => api.post(`/job-orders/${id}/status`, { status: next }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const destroy = useMutation({
    mutationFn: () => api.delete(`/job-orders/${id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      invalidate()
      navigate('/job-orders', { replace: true })
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, t('common.error')))
      setConfirmDelete(false)
    },
  })

  const handleTabChange = (next: string) => {
    const tab = next as DetailTab
    setActiveTab(tab)
    setParams(tab === 'overview' ? {} : { tab }, { replace: true })
  }

  // [Tahap 3] Tangani 404 secara langsung
  if (isError && isNotFound(error)) return <NotFoundPage />

  const back = jobOrder ? `/job-orders?status=${jobOrder.status}` : '/job-orders'
  const itemsCount = sheetData?.data.length ?? jobOrder?.items_count ?? 0
  const invoicesCount = billingData?.invoices.length ?? jobOrder?.invoices_count ?? 0

  // --- C. Render Antarmuka Detail ---
  return (
    <div className="space-y-5">
      {isLoading && (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-12 w-80 max-w-full" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-24 rounded-2xl" />
          </div>
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      )}

      {isError && !isLoading && (
        <div className="rounded-2xl border border-destructive/30 bg-card p-4 shadow-2xs">
          <QueryError onRetry={() => void refetch()} />
        </div>
      )}

      {jobOrder && (
        <>
          {/* PageHeader dengan Breadcrumb & Aksi Cepat */}
          <PageHeader
            breadcrumbs={[
              { label: t('nav.dashboard'), to: '/dashboard' },
              { label: t('board.title'), to: back },
              { label: jobOrder.jo_number },
            ]}
            backTo={back}
            title={jobOrder.subject || jobOrder.vessel_name}
            subtitle={
              [
                jobOrder.jo_number,
                jobOrder.vessel?.flag ? `(${jobOrder.vessel.flag})` : null,
                jobOrder.owner_name ?? null,
              ]
                .filter(Boolean)
                .join(' · ')
            }
            badge={
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant={STATUS_VARIANT[jobOrder.status]}
                  className="rounded-full px-3 py-0.5 text-xs font-semibold"
                >
                  {t(`board.${jobOrder.status}`)}
                </Badge>
                {jobOrder.call_type && (
                  <Badge variant="outline" className="rounded-full px-2.5 py-0.5 text-xs">
                    {CALL_TYPE_LABELS[jobOrder.call_type]}
                  </Badge>
                )}
              </div>
            }
            actions={
              <>
                {canWrite && (
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-full px-4 text-xs font-semibold"
                  >
                    <Link to={`/job-orders/${jobOrder.id}/edit`}>
                      <Pencil className="mr-1.5 size-3.5" />
                      {t('common.edit')}
                    </Link>
                  </Button>
                )}
                {canInvoice && jobOrder.status !== 'lost' && (
                  <Button
                    asChild
                    size="sm"
                    className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
                  >
                    <Link to={`/invoices/new?jobOrderId=${jobOrder.id}`}>
                      <ReceiptText className="mr-1.5 size-3.5" />
                      {t('board.createInvoice')}
                    </Link>
                  </Button>
                )}
              </>
            }
          />

          {/* Compact KPI / Metadata Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="gold-hero-gradient rounded-2xl p-4 shadow-2xs">
              <p className="text-xs font-medium opacity-85">{t('board.client')}</p>
              <p className="mt-1 truncate text-sm font-bold sm:text-base">
                {jobOrder.owner_name ?? '—'}
              </p>
              <p className="mt-1 font-mono text-xs opacity-90">
                {t('board.currency')}: {jobOrder.currency}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
              <p className="text-xs text-muted-foreground">{t('board.vessel')}</p>
              <p className="mt-1 truncate text-sm font-semibold text-foreground sm:text-base">
                {jobOrder.vessel_name}
              </p>
              <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                {jobOrder.vessel?.grt ? `GRT ${jobOrder.vessel.grt}` : 'GRT —'}
                {jobOrder.secondary_vessel_name
                  ? ` · / ${jobOrder.secondary_vessel_name}`
                  : ''}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
              <p className="text-xs text-muted-foreground">
                {t('jobSheet.totals.billing')}
              </p>
              <p className="mt-1 font-mono text-sm font-bold text-foreground tabular-nums sm:text-base">
                {sheetData?.meta
                  ? `${jobOrder.currency} ${formatAmount(sheetData.meta.billing_total)}`
                  : '—'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {itemsCount} {isId ? 'item job sheet' : 'job sheet items'}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
              <p className="text-xs text-muted-foreground">{t('board.billing')}</p>
              <div className="mt-1.5">
                <BillingStatusBadge
                  status={billingData?.billing_status ?? jobOrder.billing_status}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                {invoicesCount} {t('billing.invoices').toLowerCase()}
              </p>
            </div>
          </div>

          {/* 3 Tab Utama: Overview & Follow-ups | Job Sheet (N) | Invoices & Billing (N) */}
          <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
            <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
              <TabsTrigger value="overview" className="gap-1.5">
                <Anchor className="size-3.5" />
                {isId ? 'Ringkasan & Tindak Lanjut' : 'Overview & Follow-ups'}
              </TabsTrigger>
              <TabsTrigger value="sheet" className="gap-1.5">
                <ClipboardList className="size-3.5" />
                {t('jobSheet.title')} ({itemsCount})
              </TabsTrigger>
              <TabsTrigger value="billing" className="gap-1.5">
                <ReceiptText className="size-3.5" />
                {isId ? 'Invoice & Penagihan' : 'Invoices & Billing'} ({invoicesCount})
              </TabsTrigger>
            </TabsList>

            {/* Tab 1: Overview, Lifecycle Actions & Follow-ups */}
            <TabsContent value="overview" className="space-y-5">
              <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
                  <h2 className="text-base font-bold tracking-tight text-foreground">
                    {isId ? 'Informasi Panggilan Kapal' : 'Vessel Call Details'}
                  </h2>

                  <div className="flex flex-wrap items-center gap-2">
                    {canWrite && jobOrder.status === 'enquiry' && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 rounded-full text-destructive hover:text-destructive"
                          disabled={setCallStatus.isPending}
                          onClick={() => setCallStatus.mutate('lost')}
                        >
                          <XCircle className="mr-1.5 size-3.5" />
                          {t('board.markLost')}
                        </Button>
                        <Button
                          size="sm"
                          className="h-8 rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                          disabled={setCallStatus.isPending}
                          onClick={() => setCallStatus.mutate('ongoing')}
                        >
                          <Anchor className="mr-1.5 size-3.5" />
                          {t('board.markOngoing')}
                        </Button>
                      </>
                    )}
                    {canWrite && jobOrder.status === 'ongoing' && (
                      <Button
                        size="sm"
                        className="h-8 rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                        disabled={setCallStatus.isPending}
                        onClick={() => setCallStatus.mutate('departed')}
                      >
                        <ShipIcon className="mr-1.5 size-3.5" />
                        {t('board.markDeparted')}
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 rounded-full text-destructive hover:text-destructive"
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 className="mr-1.5 size-3.5" />
                        {t('common.delete')}
                      </Button>
                    )}
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-border/70 bg-muted/30 p-4 sm:grid-cols-3 lg:grid-cols-5">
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
                  <Fact label={t('board.superintendent')}>
                    {jobOrder.superintendent ?? '—'}
                  </Fact>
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

                {jobOrder.notes && (
                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5 text-sm">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t('common.notes')}
                    </p>
                    <p className="mt-1 whitespace-pre-line text-foreground">{jobOrder.notes}</p>
                  </div>
                )}
              </section>

              {/* Follow-ups Timeline */}
              <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
                <h2 className="text-base font-bold tracking-tight text-foreground">
                  {t('board.followUps')}
                </h2>

                {(jobOrder.follow_ups ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
                ) : (
                  <div className="space-y-2.5">
                    {(jobOrder.follow_ups ?? []).map((f) => (
                      <div
                        key={f.id}
                        className="rounded-xl border border-border bg-muted/30 p-3.5 text-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant="outline" className="rounded-full font-mono text-xs">
                            {formatDate(f.follow_up_date)}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {f.created_by ?? ''}
                          </span>
                        </div>
                        <p className="mt-1.5 text-foreground">{f.note}</p>
                      </div>
                    ))}
                  </div>
                )}

                {canWrite && (
                  <form
                    className="flex flex-col gap-2 sm:flex-row"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (followUpNote.trim()) addFollowUp.mutate()
                    }}
                  >
                    <Input
                      placeholder={t('board.note')}
                      value={followUpNote}
                      onChange={(e) => setFollowUpNote(e.target.value)}
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      className="shrink-0 rounded-full"
                      disabled={!followUpNote.trim() || addFollowUp.isPending}
                    >
                      <MessageSquarePlus className="mr-1.5 size-4" />
                      {t('board.addFollowUp')}
                    </Button>
                  </form>
                )}
              </section>
            </TabsContent>

            {/* Tab 2: Job Sheet */}
            <TabsContent value="sheet">
              <JobSheetPanel jobOrder={jobOrder} />
            </TabsContent>

            {/* Tab 3: Invoices & Billing */}
            <TabsContent value="billing">
              <JobOrderBillingCard jobOrder={jobOrder} />
            </TabsContent>
          </Tabs>

          {/* Dialog Konfirmasi Hapus Job Order */}
          <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
            <AlertDialogContent className="rounded-2xl">
              <AlertDialogHeader>
                <AlertDialogTitle>{t('board.confirmDeleteTitle')}</AlertDialogTitle>
                <AlertDialogDescription>
                  <span className="font-medium">{jobOrder.vessel_name}</span> —{' '}
                  {t('board.confirmDeleteBody')}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="rounded-full">
                  {t('common.cancel')}
                </AlertDialogCancel>
                <AlertDialogAction
                  className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  disabled={destroy.isPending}
                  onClick={() => destroy.mutate()}
                >
                  {t('common.delete')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  )
}
