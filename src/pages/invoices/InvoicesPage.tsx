/**
 * ============================================================================
 * @file InvoicesPage.tsx
 * @description Halaman daftar seluruh invoice (terbaru lebih dulu) dengan filter
 *              status, jenis invoice, pencarian terdebounced, ekspor XLSX/PDF,
 *              serta tombol pembuatan draft invoice baru.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Inisialisasi State & Query: Membaca parameter URL awal (`?status=`) dan
 *    menyinkronkan filter (`status`, `type`, `search` debounced, `page`).
 * 2. Pengambilan Data API: Memuat daftar invoice terpaginasi via `GET /invoices`.
 * 3. Handler Interaksi: Menangani ekspor file (`GET /invoices/export`), navigasi
 *    ke halaman detail, serta pembukaan dialog `InvoiceBuilderDialog`.
 * 4. Render UI: Menampilkan header pill actions, bar filter `rounded-2xl`,
 *    `<ResponsiveTable>` (tabel desktop + kartu mobile), dan paginasi.
 * ============================================================================
 */

import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight, Download, Eye, GitBranch, List, Plus, Search } from 'lucide-react'
import { api } from '@/api/client'
import InvoiceTreeCanvas from './InvoiceTreeCanvas'
import { downloadFile } from '@/lib/download'
import { formatCurrencyAmount, formatDate } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useCan } from '@/store/auth'
import type { Invoice, Paginated } from '@/types'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import PageHeader from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

const STATUSES = ['all', 'draft', 'sent', 'paid', 'void'] as const
const TYPES = ['pre_departure', 'additional', 'proforma'] as const

/**
 * Membentuk label ringkas job order (`JO · Subjek/Kapal`) untuk sel daftar invoice.
 */
const jobOrderLabel = (jo?: Invoice['job_order']) =>
  jo ? `${jo.jo_number} · ${jo.subject || jo.vessel_name}` : '—'

// ============================================================================
// 2. KOMPONEN PENDUKUNG (HELPER COMPONENTS)
// ============================================================================

/**
 * Tautan nomor invoice menuju halaman detail, atau penanda draft/proforma jika belum bernomor seri.
 */
function InvoiceNumber({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  return (
    <Link
      to={`/invoices/${invoice.id}`}
      onClick={(e) => e.stopPropagation()}
      className="font-mono font-semibold text-foreground underline-offset-2 hover:underline"
      data-testid="invoice-link"
    >
      {invoice.display_number ?? (
        <span className="font-sans font-normal text-muted-foreground">
          {invoice.type === 'proforma' && invoice.status !== 'draft'
            ? t('invoices.proformaTitle')
            : t('invoices.draftShort')}
        </span>
      )}
    </Link>
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Daftar seluruh invoice yang dapat dibaca semua peran; aksi lanjutan berada di halaman detail invoice.
 */
export default function InvoicesPage() {
  // --- A. State, Filter & Hak Akses ---
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const canCreate = useCan('invoices.manage')

  const initial = params.get('status') ?? 'all'
  const [status, setStatus] = useState<string>(
    (STATUSES as readonly string[]).includes(initial) ? initial : 'all',
  )
  const [type, setType] = useState('all')
  const [viewMode, setViewMode] = useState<'tree' | 'table'>('tree')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)

  const filters = {
    status: status === 'all' ? undefined : status,
    type: type === 'all' ? undefined : type,
    search: debouncedSearch.trim() || undefined,
  }

  // --- B. Pengambilan Data & Handler Aksi ---
  // [Tahap 1] Muat daftar invoice terpaginasi dengan mempertahankan data sebelumnya saat transisi halaman
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['invoices', { ...filters, page }],
    queryFn: async () =>
      (await api.get<Paginated<Invoice>>('/invoices', { params: { ...filters, page } })).data,
    placeholderData: keepPreviousData,
  })

  /**
   * Mengekspor daftar invoice terfilter ke format Excel (.xlsx) atau PDF (.pdf).
   */
  const exportAs = async (format: 'xlsx' | 'pdf') => {
    // [Tahap 2] Unduh berkas ekspor dan tangani batas baris PDF (422)
    try {
      await downloadFile('/invoices/export', `invoices.${format}`, { format, ...filters })
    } catch (e) {
      // Respons berupa blob sehingga pesan JSON tidak terbaca; status 422 pada PDF menandakan baris melebihi batas.
      toast.error(
        format === 'pdf' && axios.isAxiosError(e) && e.response?.status === 422
          ? t('invoices.exportTooMany')
          : t('invoices.exportFailed'),
      )
    }
  }

  const rows = data?.data ?? []

  // [Tahap 3] Susun definisi kolom dan aksi baris untuk ResponsiveTable
  const columns: TableColumn<Invoice>[] = [
    {
      key: 'number',
      header: t('invoices.number'),
      className: 'whitespace-nowrap',
      render: (inv) => <InvoiceNumber invoice={inv} />,
      title: (inv) => inv.display_number ?? t('invoices.draftShort'),
    },
    {
      key: 'jobOrder',
      header: t('invoices.jobOrder'),
      className: 'whitespace-nowrap',
      render: (inv) =>
        inv.job_order ? (
          <Link
            to={`/job-orders/${inv.job_order.id}`}
            onClick={(e) => e.stopPropagation()}
            className="text-foreground underline-offset-2 hover:underline"
          >
            {jobOrderLabel(inv.job_order)}
          </Link>
        ) : (
          '—'
        ),
      title: (inv) => (inv.job_order ? jobOrderLabel(inv.job_order) : undefined),
    },
    {
      key: 'billedTo',
      header: t('invoices.billedTo'),
      render: (inv) => inv.billed_to ?? '—',
      title: (inv) => inv.billed_to ?? undefined,
    },
    {
      key: 'type',
      header: t('invoices.type'),
      className: 'whitespace-nowrap',
      render: (inv) =>
        inv.type === 'proforma' ? (
          <Badge
            variant="outline"
            className="border-border bg-muted/60 text-foreground"
          >
            {t(`invoices.${inv.type}`)}
          </Badge>
        ) : (
          t(`invoices.${inv.type}`)
        ),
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
          {inv.status === 'sent' &&
            inv.balance_due !== undefined &&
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

  const actions: RowAction<Invoice>[] = [
    {
      key: 'view',
      label: t('invoices.tabDetails'),
      icon: Eye,
      onClick: (inv) => navigate(`/invoices/${inv.id}`),
    },
  ]

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-5">
      {/* Header Halaman & Tombol Aksi Pill */}
      <PageHeader
        breadcrumbs={[{ label: t('invoices.title') }]}
        title={t('invoices.title')}
        subtitle={data ? t('common.total', { count: data.total }) : undefined}
        actions={
          <>
            <div className="inline-flex items-center rounded-full border border-border bg-muted/40 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
                  viewMode === 'tree'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <GitBranch className="size-3.5" />
                Kanvas Tree
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
                  viewMode === 'table'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <List className="size-3.5" />
                Tabel
              </button>
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 rounded-full px-4 gap-1.5">
                  <Download className="size-4" />
                  {t('invoices.export')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => void exportAs('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportAs('pdf')}>PDF (.pdf)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {canCreate && (
              <Button asChild size="sm" className="h-9 rounded-full px-4 gap-1.5 shadow-2xs">
                <Link to="/invoices/new">
                  <Plus className="size-4" />
                  {t('invoices.newInvoice')}
                </Link>
              </Button>
            )}
          </>
        }
      />

      {viewMode === 'tree' ? (
        <InvoiceTreeCanvas
          onFocusEdit={(invId) => navigate(`/invoices/${invId}/edit`)}
          onCreateInvoice={(joId) => navigate(`/invoices/new?jobOrderId=${joId}`)}
        />
      ) : (
        <>
      {/* Bar Filter & Pencarian */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="overflow-x-auto no-scrollbar max-w-full">
          <Tabs
            value={status}
            onValueChange={(v) => {
              setStatus(v)
              setPage(1)
            }}
          >
            <TabsList className="rounded-full">
              <TabsTrigger value="all" className="rounded-full">{t('common.all')}</TabsTrigger>
              <TabsTrigger value="draft" className="rounded-full">{t('invoices.draft')}</TabsTrigger>
              <TabsTrigger value="sent" className="rounded-full">{t('invoices.sent')}</TabsTrigger>
              <TabsTrigger value="paid" className="rounded-full">{t('invoices.paid')}</TabsTrigger>
              <TabsTrigger value="void" className="rounded-full">{t('invoices.void')}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-9 rounded-full"
              placeholder={t('common.search')}
              aria-label={t('common.search')}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
          </div>

          <Select
            value={type}
            onValueChange={(v) => {
              setType(v)
              setPage(1)
            }}
          >
            <SelectTrigger className="w-full sm:w-44 rounded-full" aria-label={t('invoices.type')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('invoices.allTypes')}</SelectItem>
              {TYPES.map((v) => (
                <SelectItem key={v} value={v}>
                  {t(`invoices.${v}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Tabel Data Responsif (Desktop Full-Width Table + Mobile Stacked Cards) */}
      <ResponsiveTable<Invoice>
        rows={rows}
        rowKey={(inv) => inv.id}
        columns={columns}
        actions={actions}
        onRowClick={(inv) => navigate(`/invoices/${inv.id}`)}
        rowTestId={() => 'invoice-row'}
        rowClassName={(inv) => (inv.status === 'void' ? 'text-muted-foreground' : undefined)}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        emptyText={t('invoices.noInvoices')}
      />

      {/* Paginasi */}
      {data && data.last_page > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {t('common.pageOf', { page: data.current_page, last: data.last_page })}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full gap-1"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft className="size-4" />
            {t('common.previous')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full gap-1"
            disabled={page >= data.last_page}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('common.next')}
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}
        </>
      )}
    </div>
  )
}
