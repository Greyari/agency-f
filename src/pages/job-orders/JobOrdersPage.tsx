/**
 * ============================================================================
 * @file JobOrdersPage.tsx
 * @description Halaman papan operasional Job Order dengan `<PageHeader>`,
 *              tab status lifecycle (`enquiry`, `appointed`, `ongoing`, `departed`, `lost`),
 *              pencarian, tabel responsif (`<ResponsiveTable>`), dan navigasi ke
 *              halaman form penuh (`/job-orders/new`, `/job-orders/:id/edit`) serta
 *              detail terstruktur (`/job-orders/:id`).
 *
 * ALUR KERJA (JOB ORDERS BOARD FLOW):
 * 1. Membaca parameter status dari URL (`?status=...`) dan memuat daftar job order
 *    terpaginasi via `GET /job-orders`.
 * 2. Merender `<PageHeader>` breadcrumb, tab filter status + bilah pencarian pill,
 *    dan `<ResponsiveTable>` (tabel penuh di desktop, kartu bertumpuk di mobile).
 * 3. Tombol `+ New Job Order` dan `Edit` menavigasi ke halaman form penuh
 *    `JobOrderFormPage`, sementara klik baris/Detail membuka detail atau modal
 *    ringkas tindak lanjut & transisi status.
 * ============================================================================
 */

import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  Anchor,
  Eye,
  ListChecks,
  MessageSquarePlus,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Ship as ShipIcon,
  Trash2,
  XCircle,
} from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatDate, formatDateTime } from '@/lib/format'
import { picNames } from '@/lib/jobOrders'
import { useCan } from '@/store/auth'
import type { CallType, JobOrder, Paginated } from '@/types'
import BillingStatusBadge from '@/components/BillingStatusBadge'
import PageHeader from '@/components/PageHeader'
import ResponsiveTable, {
  type RowAction,
  type TableColumn,
} from '@/components/ResponsiveTable'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { QueryError } from '@/components/ui/query-error'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

// ============================================================================
// 1. KONSTANTA (CALL TYPE LABELS)
// ============================================================================

const CALL_TYPE_LABELS: Record<CallType, string> = {
  in: 'In',
  out: 'Out',
  in_out: 'In & Out',
  shifting: 'Shifting',
}

// ============================================================================
// 2. KOMPONEN UTAMA (JOB ORDERS PAGE)
// ============================================================================

/**
 * Papan operasional daftar Job Order dengan filter status, paginasi, serta
 * aksi cepat tindak lanjut, edit, dan navigasi ke halaman detail.
 */
export default function JobOrdersPage() {
  // --- A. State, Kapabilitas & Query Data ---
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const canWrite = useCan('joborders.manage')
  const canInvoice = useCan('invoices.manage')
  const canDelete = useCan('joborders.delete')

  const [status, setStatus] = useState(params.get('status') ?? 'enquiry')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')

  const [deleting, setDeleting] = useState<JobOrder | null>(null)
  const [detail, setDetail] = useState<JobOrder | null>(null)
  const [followUpNote, setFollowUpNote] = useState('')

  // [Tahap 1] Muat daftar job order sesuai tab status, halaman, dan kata kunci pencarian
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['job-orders', { status, page, search }],
    queryFn: async () =>
      (
        await api.get<Paginated<JobOrder>>('/job-orders', {
          params: { status, page, search: search || undefined },
        })
      ).data,
  })
  const rows = data?.data ?? []

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
  }

  // --- B. Mutasi Ringkas Status, Follow-up & Hapus ---
  // [Tahap 2] Hapus job order jika belum memiliki item job sheet atau invoice
  const destroy = useMutation({
    mutationFn: (call: JobOrder) => api.delete(`/job-orders/${call.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleting(null)
      setDetail(null)
      invalidate()
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, t('common.error')))
      setDeleting(null)
    },
  })

  const setCallStatus = useMutation({
    mutationFn: ({ call, next }: { call: JobOrder; next: string }) =>
      api.post(`/job-orders/${call.id}/status`, { status: next }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDetail(null)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const addFollowUp = useMutation({
    mutationFn: (call: JobOrder) =>
      api.post(`/job-orders/${call.id}/follow-ups`, {
        date: new Date().toISOString().slice(0, 10),
        note: followUpNote,
      }),
    onSuccess: ({ data: res }) => {
      toast.success(t('common.saved'))
      setFollowUpNote('')
      setDetail(res.data)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  // --- C. Definisi Kolom & Aksi ResponsiveTable ---
  const columns: TableColumn<JobOrder>[] = [
    {
      key: 'jo_number',
      header: t('board.joNumber'),
      className: 'whitespace-nowrap',
      render: (c) => (
        <Link
          to={`/job-orders/${c.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-mono text-xs font-semibold text-gold-text underline-offset-2 hover:underline"
        >
          {c.jo_number}
        </Link>
      ),
    },
    {
      key: 'vessel',
      header: t('board.vessel'),
      render: (c) => (
        <div>
          <div className="font-medium text-foreground">
            {c.vessel_name}
            {c.vessel?.flag && (
              <span className="ml-1 text-xs text-muted-foreground">({c.vessel.flag})</span>
            )}
          </div>
          {(c.secondary_vessel_name || c.call_type) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {c.secondary_vessel_name && <span>/ {c.secondary_vessel_name}</span>}
              {c.call_type && (
                <Badge variant="outline" className="rounded-full px-1.5 py-0 text-[10px]">
                  {CALL_TYPE_LABELS[c.call_type]}
                </Badge>
              )}
            </div>
          )}
        </div>
      ),
      title: (c) => c.subject ?? c.vessel_name,
    },
    {
      key: 'client',
      header: t('board.client'),
      render: (c) => (
        <span className="text-muted-foreground">{c.owner_name ?? '—'}</span>
      ),
    },
    {
      key: 'eta',
      header: t('board.eta'),
      className: 'whitespace-nowrap',
      render: (c) => <span className="font-mono text-xs">{formatDate(c.eta)}</span>,
    },
    {
      key: 'etd',
      header: t('board.etd'),
      className: 'whitespace-nowrap',
      render: (c) => <span className="font-mono text-xs">{formatDate(c.etd)}</span>,
    },
    {
      key: 'superintendent',
      header: t('board.superintendent'),
      render: (c) => <span>{c.superintendent ?? '—'}</span>,
    },
    {
      key: 'pic',
      header: t('board.pic'),
      render: (c) => <span className="text-xs text-muted-foreground">{picNames(c)}</span>,
    },
    {
      key: 'billing',
      header: t('board.billing'),
      render: (c) => <BillingStatusBadge status={c.billing_status} />,
    },
  ]

  const actions: RowAction<JobOrder>[] = [
    {
      key: 'details',
      label: t('board.details'),
      icon: Eye,
      onClick: (c) => setDetail(c),
    },
    {
      key: 'edit',
      label: t('common.edit'),
      icon: Pencil,
      hidden: () => !canWrite,
      onClick: (c) => navigate(`/job-orders/${c.id}/edit`),
    },
  ]

  // --- D. Render Antarmuka Papan Job Order ---
  return (
    <div className="space-y-5">
      {/* Header Halaman dengan Breadcrumb */}
      <PageHeader
        breadcrumbs={[
          { label: t('nav.dashboard'), to: '/dashboard' },
          { label: t('board.title') },
        ]}
        title={t('board.title')}
        subtitle={data ? t('common.total', { count: data.total }) : undefined}
        actions={
          canWrite && (
            <Button
              asChild
              className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
            >
              <Link to={`/job-orders/new?status=${status}`}>
                <Plus className="mr-1.5 size-4" /> {t('board.newCall')}
              </Link>
            </Button>
          )
        }
      />

      {/* Bilah Filter Tab Status & Pencarian */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <Tabs
          value={status}
          onValueChange={(v) => {
            setStatus(v)
            setPage(1)
          }}
          className="w-full sm:w-auto"
        >
          <TabsList className="w-full overflow-x-auto sm:w-auto">
            <TabsTrigger value="enquiry">{t('board.enquiry')}</TabsTrigger>
            <TabsTrigger value="appointed">{t('board.appointed')}</TabsTrigger>
            <TabsTrigger value="ongoing">{t('board.ongoing')}</TabsTrigger>
            <TabsTrigger value="departed">{t('board.departed')}</TabsTrigger>
            <TabsTrigger value="lost">{t('board.lost')}</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
          <Input
            className="rounded-full bg-muted/40 pl-9 text-sm"
            placeholder={t('common.search')}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>
      </div>

      {/* Daftar Job Order Responsif (Tabel Desktop / Kartu Mobile) */}
      {isError && !isLoading ? (
        <div className="rounded-2xl border border-destructive/30 bg-card p-4 shadow-2xs">
          <QueryError onRetry={() => void refetch()} />
        </div>
      ) : (
        <ResponsiveTable<JobOrder>
          rows={rows}
          rowKey={(c) => c.id}
          onRowClick={(c) => navigate(`/job-orders/${c.id}`)}
          columns={columns}
          actions={actions}
          isLoading={isLoading}
          emptyText={t('board.noCalls')}
        />
      )}

      {/* Kontrol Paginasi */}
      {data && data.last_page > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
          <span className="text-xs text-muted-foreground tabular-nums">
            {t('common.pageOf', { page: data.current_page, last: data.last_page })}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            {t('common.previous')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            disabled={page >= data.last_page}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('common.next')}
          </Button>
        </div>
      )}

      {/* Modal Ringkas Tindak Lanjut & Transisi Status */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-h-[92svh] overflow-y-auto rounded-2xl sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span>
                {detail ? `${detail.jo_number} · ${detail.subject || detail.vessel_name}` : ''}
              </span>
              {detail?.call_type && (
                <Badge variant="outline" className="rounded-full text-xs">
                  {CALL_TYPE_LABELS[detail.call_type]}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              {detail?.owner_name ?? '—'} · {t('board.eta')} {formatDate(detail?.eta)} ·{' '}
              {detail?.location ?? '—'} · {t('board.pic')} {detail ? picNames(detail) : '—'}
              {detail?.secondary_vessel_name ? ` · Barge: ${detail.secondary_vessel_name}` : ''}
              <br />
              {t('board.ata')} {formatDateTime(detail?.ata)} · {t('board.atd')}{' '}
              {formatDateTime(detail?.atd)} · {detail?.currency}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Label>{t('board.followUps')}</Label>
            <div className="max-h-48 space-y-2 overflow-y-auto">
              {(detail?.follow_ups ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
              )}
              {(detail?.follow_ups ?? []).map((f) => (
                <div
                  key={f.id}
                  className="rounded-xl border border-border bg-muted/30 p-3 text-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline" className="rounded-full font-mono text-xs">
                      {formatDate(f.follow_up_date)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{f.created_by ?? ''}</span>
                  </div>
                  <p className="mt-1.5">{f.note}</p>
                </div>
              ))}
            </div>
            {canWrite && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder={t('board.note')}
                  value={followUpNote}
                  onChange={(e) => setFollowUpNote(e.target.value)}
                />
                <Button
                  variant="outline"
                  className="shrink-0 rounded-full"
                  disabled={!followUpNote.trim() || addFollowUp.isPending}
                  onClick={() => detail && addFollowUp.mutate(detail)}
                >
                  <MessageSquarePlus className="mr-1.5 size-4" /> {t('board.addFollowUp')}
                </Button>
              </div>
            )}
          </div>

          <DialogFooter className="flex-wrap gap-2 pt-2">
            {detail && (
              <Button variant="outline" className="rounded-full" asChild>
                <Link to={`/job-orders/${detail.id}`}>
                  <ListChecks className="mr-1.5 size-4" /> {t('board.jobSheet')}
                </Link>
              </Button>
            )}
            {canDelete && detail && (
              <Button
                variant="outline"
                className="rounded-full text-destructive hover:text-destructive"
                onClick={() => setDeleting(detail)}
              >
                <Trash2 className="mr-1.5 size-4" /> {t('common.delete')}
              </Button>
            )}
            {canWrite && detail && (
              <Button variant="outline" className="rounded-full" asChild>
                <Link to={`/job-orders/${detail.id}/edit`}>
                  <Pencil className="mr-1.5 size-4" /> {t('common.edit')}
                </Link>
              </Button>
            )}
            {canInvoice && detail && detail.status !== 'lost' && (
              <Button variant="outline" className="rounded-full" asChild>
                <Link to={`/invoices/new?jobOrderId=${detail.id}`}>
                  <ReceiptText className="mr-1.5 size-4" /> {t('board.createInvoice')}
                </Link>
              </Button>
            )}
            {canWrite && detail?.status === 'enquiry' && (
              <>
                <Button
                  variant="outline"
                  className="rounded-full text-destructive hover:text-destructive"
                  onClick={() => setCallStatus.mutate({ call: detail, next: 'lost' })}
                >
                  <XCircle className="mr-1.5 size-4" /> {t('board.markLost')}
                </Button>
                <Button
                  variant="outline"
                  className="rounded-full font-semibold"
                  onClick={() => setCallStatus.mutate({ call: detail, next: 'appointed' })}
                >
                  <Anchor className="mr-1.5 size-4" /> {t('board.markAppointed')}
                </Button>
                <Button
                  className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                  onClick={() => setCallStatus.mutate({ call: detail, next: 'ongoing' })}
                >
                  <ShipIcon className="mr-1.5 size-4" /> {t('board.markOngoing')}
                </Button>
              </>
            )}
            {canWrite && detail?.status === 'appointed' && (
              <>
                <Button
                  variant="outline"
                  className="rounded-full text-destructive hover:text-destructive"
                  onClick={() => setCallStatus.mutate({ call: detail, next: 'lost' })}
                >
                  <XCircle className="mr-1.5 size-4" /> {t('board.markLost')}
                </Button>
                <Button
                  className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                  onClick={() => setCallStatus.mutate({ call: detail, next: 'ongoing' })}
                >
                  <Anchor className="mr-1.5 size-4" /> {t('board.markOngoing')}
                </Button>
              </>
            )}
            {canWrite && detail?.status === 'ongoing' && (
              <Button
                className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                onClick={() => setCallStatus.mutate({ call: detail, next: 'departed' })}
              >
                <ShipIcon className="mr-1.5 size-4" /> {t('board.markDeparted')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Job Order */}
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('board.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleting?.vessel_name}</span> —{' '}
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
              onClick={() => deleting && destroy.mutate(deleting)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
