/**
 * ============================================================================
 * @file VesselDetailPage.tsx
 * @description Halaman detail satu kapal tamu (`/reference/vessels/:id`) yang
 *              menampilkan spesifikasi maritim (`GR (Gross Ton)`, `LOA`,
 *              `Trade Type`, `Flag`), Perusahaan Default (`default_client`),
 *              serta riwayat lengkap kunjungan kapal (`job_orders`) & invoice
 *              lintas kunjungan.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Pengambilan Data: Memuat riwayat kapal via `GET /vessels/{id}/history`
 *    (mengembalikan `vessel`, `job_orders`, `invoices`, dan `summary`).
 * 2. Kartu Ringkasan: Menampilkan metadata spesifikasi kapal, Perusahaan Default
 *    (`To` & `Attn`), dan metrik total kunjungan / total invoice.
 * 3. Tab Riwayat Kunjungan & Invoice: Menampilkan daftar job order dan invoice
 *    terkait melalui `<ResponsiveTable>` lengkap dengan tautan langsung.
 * ============================================================================
 */

import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import axios from 'axios'
import { Anchor, Building2, Eye, FileSpreadsheet, Plus, Ship } from 'lucide-react'
import { api } from '@/api/client'
import { formatCurrencyAmount, formatDate } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { useCan } from '@/store/auth'
import type { Invoice, JobOrder, VesselHistory } from '@/types'
import BillingStatusBadge from '@/components/BillingStatusBadge'
import PageHeader from '@/components/PageHeader'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import NotFoundPage from '@/pages/errors/NotFoundPage'

// ============================================================================
// 1. HELPER & KOMPONEN PENDUKUNG (HELPERS & SUB-COMPONENTS)
// ============================================================================

const isNotFound = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 404

const jobOrderStatusVariant: Record<
  JobOrder['status'],
  'outline' | 'default' | 'secondary' | 'destructive'
> = {
  enquiry: 'outline',
  appointed: 'default',
  ongoing: 'default',
  departed: 'secondary',
  lost: 'destructive',
}

/**
 * Pasangan label-nilai ringkas untuk grid spesifikasi kapal.
 */
function SpecFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium">{children}</dd>
    </div>
  )
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman detail kapal dengan ringkasan spesifikasi dan riwayat kunjungan / invoice.
 */
export default function VesselDetailPage() {
  // --- A. Parameter, Hak Akses & Pengambilan Data ---
  const { t } = useTranslation()
  const { id = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const canCreateCall = useCan('joborders.create')
  const [tab, setTab] = useState<'calls' | 'invoices'>('calls')

  // [Tahap 1] Muat histori lengkap kapal dari endpoint /vessels/{id}/history
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['vessel-history', id],
    enabled: !!id,
    queryFn: async () => (await api.get<{ data: VesselHistory }>(`/vessels/${id}/history`)).data.data,
    retry: (count, e) => !isNotFound(e) && count < 1,
  })

  if (isError && isNotFound(error)) return <NotFoundPage />

  const vessel = data?.vessel
  const calls = data?.job_orders ?? []
  const invoices = data?.invoices ?? []
  const summary = data?.summary ?? { total_calls: 0, total_invoices: 0 }

  // [Tahap 2] Konfigurasi kolom & aksi untuk tabel riwayat kunjungan dan invoice
  const callColumns: TableColumn<JobOrder>[] = [
    {
      key: 'joNumber',
      header: t('board.joNumber'),
      className: 'whitespace-nowrap',
      render: (jo) => (
        <Link
          to={`/job-orders/${jo.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-mono font-semibold text-foreground underline-offset-2 hover:underline"
        >
          {jo.jo_number}
        </Link>
      ),
    },
    {
      key: 'subject',
      header: t('invoices.subject'),
      render: (jo) => (
        <div className="min-w-0">
          <div className="font-medium truncate">{jo.subject || jo.vessel_name}</div>
          {jo.secondary_vessel_name && (
            <div className="text-xs text-muted-foreground">+ {jo.secondary_vessel_name}</div>
          )}
        </div>
      ),
    },
    {
      key: 'client',
      header: t('board.client'),
      render: (jo) => jo.owner_name ?? '—',
    },
    {
      key: 'schedule',
      header: `${t('board.eta')} / ${t('board.etd')}`,
      className: 'whitespace-nowrap',
      render: (jo) => (
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {formatDate(jo.eta)} → {formatDate(jo.etd)}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (jo) => (
        <Badge variant={jobOrderStatusVariant[jo.status]}>{t(`board.${jo.status}`)}</Badge>
      ),
    },
    {
      key: 'billing',
      header: t('board.billing'),
      render: (jo) =>
        jo.billing_status ? <BillingStatusBadge status={jo.billing_status} /> : '—',
    },
  ]

  const callActions: RowAction<JobOrder>[] = [
    {
      key: 'view',
      label: t('board.details'),
      icon: Eye,
      onClick: (jo) => navigate(`/job-orders/${jo.id}`),
    },
  ]

  const invoiceColumns: TableColumn<Invoice>[] = [
    {
      key: 'number',
      header: t('invoices.number'),
      className: 'whitespace-nowrap',
      render: (inv) => (
        <Link
          to={`/invoices/${inv.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-mono font-semibold text-foreground underline-offset-2 hover:underline"
        >
          {inv.display_number ??
            (inv.type === 'proforma' && inv.status !== 'draft'
              ? t('invoices.proformaTitle')
              : t('invoices.draftShort'))}
        </Link>
      ),
    },
    {
      key: 'type',
      header: t('invoices.type'),
      render: (inv) => t(`invoices.${inv.type}`),
    },
    {
      key: 'billedTo',
      header: t('invoices.billedTo'),
      render: (inv) => inv.billed_to ?? '—',
    },
    {
      key: 'invoiceDate',
      header: t('invoices.invoiceDate'),
      className: 'whitespace-nowrap',
      render: (inv) => (
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {formatDate(inv.invoice_date)}
        </span>
      ),
    },
    {
      key: 'total',
      header: t('invoices.total'),
      align: 'right',
      className: 'whitespace-nowrap',
      render: (inv) => (
        <div className="space-y-0.5 text-right">
          <div className="font-semibold tabular-nums">
            {formatCurrencyAmount(inv.currency, inv.total)}
          </div>
          {inv.balance_due !== undefined &&
            Number(inv.paid_amount ?? 0) > 0 &&
            Number(inv.balance_due) > 0 && (
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {t('invoices.balanceDue')}: {formatCurrencyAmount(inv.currency, inv.balance_due)}
              </div>
            )}
        </div>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (inv) => (
        <Badge variant={invoiceStatusVariant[inv.status]}>{t(`invoices.${inv.status}`)}</Badge>
      ),
    },
  ]

  const invoiceActions: RowAction<Invoice>[] = [
    {
      key: 'view',
      label: t('invoices.tabDetails'),
      icon: Eye,
      onClick: (inv) => navigate(`/invoices/${inv.id}`),
    },
  ]

  // --- B. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: t('reference.vessels'), to: '/reference/vessels' },
          { label: vessel?.name ?? '…' },
        ]}
        backTo="/reference/vessels"
        title={vessel?.name ?? t('reference.vesselDetail')}
        subtitle={t('reference.vesselDetail')}
        badge={
          vessel ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={vessel.is_active ? 'secondary' : 'outline'}>
                {vessel.is_active ? t('common.active') : t('common.inactive')}
              </Badge>
              {vessel.trade_type && (
                <Badge variant="outline">
                  {t(`reference.tradeTypes.${vessel.trade_type}`)}
                </Badge>
              )}
            </div>
          ) : undefined
        }
        actions={
          canCreateCall ? (
            <Button asChild size="sm" className="h-9 rounded-full px-4 gap-1.5 shadow-2xs">
              <Link to="/job-orders/new">
                <Plus className="size-4" />
                {t('board.newCall')}
              </Link>
            </Button>
          ) : undefined
        }
      />

      {isLoading && (
        <div className="space-y-4" aria-busy="true">
          <div className="grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-44 rounded-2xl lg:col-span-2" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
          <Skeleton className="h-56 w-full rounded-2xl" />
        </div>
      )}

      {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}

      {vessel && (
        <>
          {/* Ringkasan Spesifikasi Kapal, Perusahaan Default & Statistik Kunjungan */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="rounded-2xl shadow-2xs lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Ship className="size-4 text-muted-foreground" />
                  {t('reference.vesselSpecs')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
                  <SpecFact label={t('reference.flag')}>{vessel.flag ?? '—'}</SpecFact>
                  <SpecFact label={t('reference.grt')}>
                    <span className="tabular-nums">{vessel.grt ?? '—'}</span>
                  </SpecFact>
                  <SpecFact label={t('reference.grtNumeric')}>
                    <span className="font-mono tabular-nums">
                      {vessel.grt_numeric ?? '—'}
                    </span>
                  </SpecFact>
                  <SpecFact label={t('reference.loaMeters')}>
                    <span className="font-mono tabular-nums">
                      {vessel.loa_meters ?? '—'}
                    </span>
                  </SpecFact>
                  <SpecFact label={t('reference.tradeType')}>
                    {vessel.trade_type ? t(`reference.tradeTypes.${vessel.trade_type}`) : '—'}
                  </SpecFact>
                  <SpecFact label={t('reference.exVesselName')}>
                    {vessel.ex_vessel_name ?? '—'}
                  </SpecFact>
                </dl>

                {/* Perusahaan Default (Bill To) tertaut */}
                <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Building2 className="size-3.5" />
                    {t('reference.defaultClient')}
                  </div>
                  {vessel.default_client ? (
                    <div className="mt-1.5 space-y-1 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {vessel.default_client.name}
                        </span>
                        {vessel.default_client.default_currency && (
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {vessel.default_client.default_currency}
                          </Badge>
                        )}
                      </div>
                      {(vessel.default_client.contact_name ||
                        vessel.default_client.contact_email ||
                        vessel.default_client.contact_phone) && (
                        <div className="text-xs text-muted-foreground">
                          {[
                            vessel.default_client.contact_name,
                            vessel.default_client.contact_email,
                            vessel.default_client.contact_phone,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                      {vessel.default_client.billing_address && (
                        <p className="whitespace-pre-line text-xs text-muted-foreground">
                          {vessel.default_client.billing_address}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">{t('board.noClient')}</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Kartu Statistik Kunjungan & Invoice */}
            <Card className="rounded-2xl shadow-2xs">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Anchor className="size-4 text-muted-foreground" />
                  {t('reference.vesselDetail')}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-1">
                <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5">
                  <div className="text-xs text-muted-foreground">{t('reference.totalCalls')}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{summary.total_calls}</div>
                </div>
                <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5">
                  <div className="text-xs text-muted-foreground">
                    {t('reference.totalInvoices')}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-2xl font-bold tabular-nums">
                    <FileSpreadsheet className="size-5 text-muted-foreground" />
                    {summary.total_invoices}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Tab Riwayat Kunjungan Kapal & Daftar Invoice */}
          <Tabs value={tab} onValueChange={(v) => setTab(v as 'calls' | 'invoices')}>
            <TabsList className="h-auto max-w-full flex-wrap rounded-2xl sm:rounded-full">
              <TabsTrigger value="calls" className="rounded-full">
                {t('board.title')} ({calls.length})
              </TabsTrigger>
              <TabsTrigger value="invoices" className="rounded-full">
                {t('invoices.title')} ({invoices.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="calls" className="mt-4">
              <ResponsiveTable<JobOrder>
                rows={calls}
                rowKey={(jo) => jo.id}
                columns={callColumns}
                actions={callActions}
                onRowClick={(jo) => navigate(`/job-orders/${jo.id}`)}
                emptyText={t('reference.noCallsForVessel')}
              />
            </TabsContent>

            <TabsContent value="invoices" className="mt-4">
              <ResponsiveTable<Invoice>
                rows={invoices}
                rowKey={(inv) => inv.id}
                columns={invoiceColumns}
                actions={invoiceActions}
                onRowClick={(inv) => navigate(`/invoices/${inv.id}`)}
                emptyText={t('reference.noInvoicesForVessel')}
              />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  )
}
