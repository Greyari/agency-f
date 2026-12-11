/**
 * ============================================================================
 * @file ClientsPage.tsx
 * @description Halaman direktori Companies (Bill To) / Principal pemilik kapal
 *              lengkap dengan pencarian, paginasi server-side, tabel responsif
 *              (`<ResponsiveTable>`), Right Slide-over Detail Sheet, modal Tambah/Ubah
 *              (termasuk fax, website, dan diskon kontrak default), serta konfirmasi hapus.
 *
 * ALUR KERJA (CLIENTS CRUD FLOW):
 * 1. Memuat daftar klien terpaginasi dari `GET /clients` dengan filter pencarian.
 * 2. Merender tabel full-width di desktop dan kartu bertumpuk di mobile via
 *    `<ResponsiveTable>` lengkap dengan aksi Lihat Rincian, Ubah, dan Hapus.
 * 3. Membuka Right Slide-over `<Sheet>` saat baris/ikon detail diklik untuk
 *    menampilkan detail kontak, fax, website, diskon default, dan termin pembayaran.
 * 4. Menangani pembuatan/pembaruan klien melalui `<Dialog dirty={dirty}>`
 *    serta validasi field-level dari server (`getFieldErrors`).
 * ============================================================================
 */

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  Anchor,
  Building2,
  CalendarClock,
  Coins,
  Eye,
  FileText,
  Globe,
  Mail,
  MapPin,
  Pencil,
  Percent,
  Phone,
  Plus,
  Printer,
  Search,
  Ship,
  Trash2,
  User,
} from 'lucide-react'
import { api } from '@/api/client'
import { CURRENCIES, type Currency } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatCurrencyAmount } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { Client, Invoice, JobOrder, Paginated } from '@/types'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { QueryError } from '@/components/ui/query-error'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

const PAGE_SIZE = 25

/** Struktur state formulir pendaftaran dan pembaruan klien. */
type Form = {
  name: string
  legalName: string
  contactName: string
  contactEmail: string
  contactPhone: string
  fax: string
  website: string
  billingAddress: string
  isActive: boolean
  defaultCurrency: Currency
  paymentTermsDays: string
  defaultDiscountPct: string
}

const emptyForm: Form = {
  name: '',
  legalName: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  fax: '',
  website: '',
  billingAddress: '',
  isActive: true,
  defaultCurrency: 'USD',
  paymentTermsDays: '',
  defaultDiscountPct: '',
}

// ============================================================================
// 2. KOMPONEN UTAMA (CLIENTS PAGE)
// ============================================================================

/**
 * Mengelola direktori klien kapal dengan paginasi server, filter pencarian,
 * drawer detail samping kanan, serta modal CRUD tervalidasi.
 */
export default function ClientsPage() {
  // --- A. State, Kapabilitas & Query Data ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const qc = useQueryClient()
  const canWrite = useCan('clients.manage')
  const canDelete = useCan('clients.delete')

  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Client | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null)
  const [detailTarget, setDetailTarget] = useState<Client | null>(null)
  const [detailTab, setDetailTab] = useState<'info' | 'vessels' | 'calls' | 'invoices'>('info')
  const dirty = useDirty(dialogOpen, form)

  const { data: clientVessels = [] } = useQuery({
    queryKey: ['client-vessels', detailTarget?.id],
    enabled: !!detailTarget,
    queryFn: async () => {
      const res = await api.get<Paginated<{ id: string; name: string; flag?: string; grt?: number; default_client_id?: string }>>('/vessels', { params: { limit: 200 } })
      return res.data.data.filter((v) => v.default_client_id === detailTarget?.id)
    },
  })

  const { data: clientCalls = [] } = useQuery({
    queryKey: ['client-calls', detailTarget?.id],
    enabled: !!detailTarget,
    queryFn: async () => {
      const res = await api.get<Paginated<JobOrder>>('/job-orders', {
        params: { client_id: detailTarget?.id, limit: 100 },
      })
      return res.data.data
    },
  })

  const { data: clientInvoices = [] } = useQuery({
    queryKey: ['client-invoices', detailTarget?.id],
    enabled: !!detailTarget,
    queryFn: async () => {
      const res = await api.get<Paginated<Invoice>>('/invoices', {
        params: { client_id: detailTarget?.id, limit: 100 },
      })
      return res.data.data
    },
  })

  // [Tahap 1] Ambil daftar klien terpaginasi dari server
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['clients', { search, page }],
    // Paged on the server: the table used to download and render every client at once.
    queryFn: async () =>
      (
        await api.get<Paginated<Client>>('/clients', {
          params: { search: search || undefined, page, perPage: PAGE_SIZE },
        })
      ).data,
    placeholderData: keepPreviousData,
  })
  const rows = data?.data ?? []

  // --- B. Mutasi CRUD & Handler Form ---
  // [Tahap 2] Simpan data klien baru atau perubahan klien yang sudah ada
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name,
        legalName: form.legalName,
        contactName: form.contactName,
        contactEmail: form.contactEmail,
        contactPhone: form.contactPhone,
        fax: form.fax,
        website: form.website,
        billingAddress: form.billingAddress,
        isActive: form.isActive,
        defaultCurrency: form.defaultCurrency,
        paymentTermsDays:
          form.paymentTermsDays === '' ? null : Number(form.paymentTermsDays),
        defaultDiscountPct:
          form.defaultDiscountPct.trim() === ''
            ? null
            : form.defaultDiscountPct.trim(),
      }
      return editing
        ? api.put(`/clients/${editing.id}`, body)
        : api.post('/clients', body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDialogOpen(false)
      void qc.invalidateQueries({ queryKey: ['clients'] })
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  // [Tahap 3] Hapus (soft-delete) klien terpilih
  const remove = useMutation({
    mutationFn: (client: Client) => api.delete(`/clients/${client.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      setDetailTarget(null)
      void qc.invalidateQueries({ queryKey: ['clients'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  /** Membuka modal pendaftaran klien baru dengan form bersih. */
  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setFieldErrors({})
    setDialogOpen(true)
  }

  /** Membuka modal ubah klien dengan nilai awal dari baris terpilih. */
  const openEdit = (c: Client) => {
    setDetailTarget(null)
    setEditing(c)
    setFieldErrors({})
    setForm({
      name: c.name,
      legalName: c.legal_name ?? '',
      contactName: c.contact_name ?? '',
      contactEmail: c.contact_email ?? '',
      contactPhone: c.contact_phone ?? '',
      fax: c.fax ?? '',
      website: c.website ?? '',
      billingAddress: c.billing_address ?? '',
      isActive: c.is_active,
      defaultCurrency: c.default_currency ?? 'USD',
      paymentTermsDays:
        c.payment_terms_days == null ? '' : String(c.payment_terms_days),
      defaultDiscountPct:
        c.default_discount_pct == null ? '' : String(c.default_discount_pct),
    })
    setDialogOpen(true)
  }

  // --- C. Definisi Kolom & Aksi ResponsiveTable ---
  const columns: TableColumn<Client>[] = [
    {
      key: 'name',
      header: t('common.name'),
      render: (c) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setDetailTarget(c)
          }}
          className="text-left font-medium text-foreground underline-offset-2 transition-colors hover:text-gold-text hover:underline"
        >
          {c.name}
        </button>
      ),
      title: (c) => c.name,
    },
    {
      key: 'legalName',
      header: t('clients.legalName'),
      render: (c) => (
        <span className="text-muted-foreground">{c.legal_name ?? '—'}</span>
      ),
    },
    {
      key: 'contactName',
      header: t('clients.contactName'),
      render: (c) => <span>{c.contact_name ?? '—'}</span>,
    },
    {
      key: 'contactEmail',
      header: t('clients.contactEmail'),
      render: (c) => (
        <span className="text-muted-foreground">{c.contact_email ?? '—'}</span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      className: 'w-28',
      render: (c) => (
        <Badge
          variant={c.is_active ? 'outline' : 'secondary'}
          className={
            c.is_active
              ? 'rounded-full border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'rounded-full text-muted-foreground'
          }
        >
          {c.is_active ? t('common.active') : t('common.inactive')}
        </Badge>
      ),
    },
  ]

  const actions: RowAction<Client>[] = [
    {
      key: 'view',
      label: t('board.details'),
      icon: Eye,
      onClick: (c) => setDetailTarget(c),
    },
    {
      key: 'edit',
      label: t('common.edit'),
      icon: Pencil,
      hidden: () => !canWrite,
      onClick: openEdit,
    },
    {
      key: 'delete',
      label: t('common.delete'),
      icon: Trash2,
      destructive: true,
      hidden: () => !(canWrite && canDelete),
      onClick: (c) => setDeleteTarget(c),
    },
  ]

  // --- D. Render Antarmuka Halaman ---
  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[
          { label: t('nav.dashboard'), to: '/dashboard' },
          { label: t('clients.title') },
        ]}
        title={t('clients.title')}
        subtitle={t('clients.subtitle')}
        actions={
          canWrite ? (
            <Button
              onClick={openCreate}
              className="h-9 self-start rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600 sm:self-auto"
            >
              <Plus className="mr-1.5 size-4" /> {t('clients.addClient')}
            </Button>
          ) : undefined
        }
      />

      {/* Bilah Pencarian & Total */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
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
        {data && (
          <p className="text-xs font-medium text-muted-foreground tabular-nums">
            {t('common.total', { count: data.total })}
          </p>
        )}
      </div>

      {/* Tabel Responsif (Desktop Table / Mobile Cards) */}
      {isError && !isLoading ? (
        <div className="rounded-2xl border border-destructive/30 bg-card p-4 shadow-2xs">
          <QueryError onRetry={() => void refetch()} />
        </div>
      ) : (
        <ResponsiveTable<Client>
          rows={rows}
          rowKey={(c) => c.id}
          onRowClick={(c) => setDetailTarget(c)}
          columns={columns}
          actions={actions}
          isLoading={isLoading}
          emptyText={t('clients.noClients')}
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

      {/* Right Slide-over Detail Sheet */}
      <Sheet open={!!detailTarget} onOpenChange={(o) => !o && setDetailTarget(null)}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 border-l border-border bg-card p-0 shadow-2xl sm:max-w-md"
        >
          {detailTarget && (
            <>
              <SheetHeader className="border-b border-border bg-muted/40 p-5">
                <div className="flex items-center justify-between gap-2 pr-8">
                  <Badge
                    variant={detailTarget.is_active ? 'outline' : 'secondary'}
                    className={
                      detailTarget.is_active
                        ? 'rounded-full border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'rounded-full text-muted-foreground'
                    }
                  >
                    {detailTarget.is_active ? t('common.active') : t('common.inactive')}
                  </Badge>
                  <span className="rounded-full border border-gold-300/70 bg-gold-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-gold-text dark:border-gold-700/50 dark:bg-gold-900/30">
                    {detailTarget.default_currency ?? 'USD'}
                  </span>
                </div>
                <SheetTitle className="mt-1 text-lg font-bold text-foreground">
                  {detailTarget.name}
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">
                  {detailTarget.legal_name ?? (isId ? 'Tanpa nama legal' : 'No legal name')}
                </SheetDescription>
              </SheetHeader>

              <Tabs
                value={detailTab}
                onValueChange={(v) => setDetailTab(v as 'info' | 'vessels' | 'calls' | 'invoices')}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="border-b border-border bg-muted/20 px-5 py-2">
                  <TabsList className="grid w-full grid-cols-4">
                    <TabsTrigger value="info" className="text-xs">
                      Info
                    </TabsTrigger>
                    <TabsTrigger value="vessels" className="text-xs">
                      {isId ? 'Kapal' : 'Vessels'} ({clientVessels.length})
                    </TabsTrigger>
                    <TabsTrigger value="calls" className="text-xs">
                      {isId ? 'Kunjungan' : 'Calls'} ({clientCalls.length})
                    </TabsTrigger>
                    <TabsTrigger value="invoices" className="text-xs">
                      Invoice ({clientInvoices.length})
                    </TabsTrigger>
                  </TabsList>
                </div>

                <TabsContent value="info" className="mt-0 flex-1 space-y-4 overflow-y-auto p-5">
                  <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-xs">
                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Building2 className="h-3.5 w-3.5" />
                      {t('clients.legalName')}
                    </span>
                    <span className="text-right font-medium text-foreground">
                      {detailTarget.legal_name ?? '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <User className="h-3.5 w-3.5" />
                      {t('clients.contactName')}
                    </span>
                    <span className="text-right font-medium text-foreground">
                      {detailTarget.contact_name ?? '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Mail className="h-3.5 w-3.5" />
                      {t('clients.contactEmail')}
                    </span>
                    <span className="truncate text-right font-medium text-foreground">
                      {detailTarget.contact_email ?? '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Phone className="h-3.5 w-3.5" />
                      {t('clients.contactPhone')}
                    </span>
                    <span className="font-mono font-medium text-foreground">
                      {detailTarget.contact_phone ?? '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Printer className="h-3.5 w-3.5" />
                      {t('settings.billing.fax')}
                    </span>
                    <span className="font-mono font-medium text-foreground">
                      {detailTarget.fax ?? '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Globe className="h-3.5 w-3.5" />
                      {t('settings.billing.website')}
                    </span>
                    <span className="truncate text-right font-medium text-foreground">
                      {detailTarget.website ?? '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Coins className="h-3.5 w-3.5" />
                      {t('clients.defaultCurrency')}
                    </span>
                    <span className="font-mono font-semibold text-gold-text">
                      {detailTarget.default_currency ?? 'USD'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Percent className="h-3.5 w-3.5" />
                      {isId ? 'Diskon Default (%)' : 'Default Discount (%)'}
                    </span>
                    <span className="font-mono font-medium text-foreground tabular-nums">
                      {detailTarget.default_discount_pct != null
                        ? `${detailTarget.default_discount_pct}%`
                        : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {t('clients.paymentTerms')}
                    </span>
                    <span className="font-mono font-medium text-foreground tabular-nums">
                      {detailTarget.payment_terms_days != null
                        ? `${detailTarget.payment_terms_days} ${isId ? 'hari' : 'days'}`
                        : '—'}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-card p-4">
                  <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <MapPin className="h-3.5 w-3.5 text-gold-text" />
                    {t('clients.billingAddress')}
                  </h3>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                    {detailTarget.billing_address || '—'}
                  </p>
                </div>
                </TabsContent>

                <TabsContent value="vessels" className="mt-0 flex-1 space-y-2.5 overflow-y-auto p-5">
                  {clientVessels.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      {isId ? 'Belum ada kapal terdaftar untuk pemilik ini.' : 'No vessels registered for this owner.'}
                    </p>
                  ) : (
                    clientVessels.map((v) => (
                      <Link
                        key={v.id}
                        to={`/reference/vessels/${v.id}`}
                        onClick={() => setDetailTarget(null)}
                        className="flex items-center justify-between rounded-xl border border-border bg-card p-3 transition-colors hover:bg-muted/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-medium text-sm text-foreground">
                            <Ship className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span className="truncate">{v.name}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {v.flag ?? '—'} · GRT {v.grt ?? '—'}
                          </p>
                        </div>
                        <Eye className="h-4 w-4 text-muted-foreground shrink-0" />
                      </Link>
                    ))
                  )}
                </TabsContent>

                <TabsContent value="calls" className="mt-0 flex-1 space-y-2.5 overflow-y-auto p-5">
                  {clientCalls.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      {isId ? 'Belum ada kunjungan kapal untuk pemilik ini.' : 'No arrival vessels for this owner.'}
                    </p>
                  ) : (
                    clientCalls.map((jo) => (
                      <Link
                        key={jo.id}
                        to={`/job-orders/${jo.id}`}
                        onClick={() => setDetailTarget(null)}
                        className="flex items-center justify-between rounded-xl border border-border bg-card p-3 transition-colors hover:bg-muted/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Anchor className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span className="font-mono text-xs font-semibold text-foreground">{jo.jo_number}</span>
                            <Badge variant="outline" className="text-[10px] uppercase">{jo.call_type}</Badge>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {jo.vessel?.name ?? jo.vessel_name} · {jo.call_type}
                          </p>
                        </div>
                        <Eye className="h-4 w-4 text-muted-foreground shrink-0" />
                      </Link>
                    ))
                  )}
                </TabsContent>

                <TabsContent value="invoices" className="mt-0 flex-1 space-y-2.5 overflow-y-auto p-5">
                  {clientInvoices.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      {isId ? 'Belum ada invoice untuk pemilik ini.' : 'No invoices for this owner.'}
                    </p>
                  ) : (
                    clientInvoices.map((inv) => (
                      <Link
                        key={inv.id}
                        to={inv.status === 'draft' ? `/invoices/${inv.id}/edit` : `/invoices/${inv.id}`}
                        onClick={() => setDetailTarget(null)}
                        className="flex items-center justify-between rounded-xl border border-border bg-card p-3 transition-colors hover:bg-muted/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span className="font-mono text-xs font-semibold text-foreground">
                              {inv.invoice_number}
                            </span>
                            <Badge variant={invoiceStatusVariant[inv.status]} className="text-[10px]">
                              {inv.status}
                            </Badge>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              v{(inv as unknown as { version_no?: number; revision_no?: number }).version_no ?? (inv as unknown as { revision_no?: number }).revision_no ?? 1}
                            </Badge>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {inv.notes || '—'}
                          </p>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground shrink-0">
                          {formatCurrencyAmount(inv.total, inv.currency)}
                        </span>
                      </Link>
                    ))
                  )}
                </TabsContent>
              </Tabs>

              <SheetFooter className="flex flex-row items-center justify-between gap-2 border-t border-border bg-muted/40 p-4 sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => setDetailTarget(null)}
                >
                  {t('common.close')}
                </Button>

                {canWrite && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openEdit(detailTarget)}
                    className="rounded-full bg-primary px-4 font-semibold text-primary-foreground hover:bg-gold-600"
                  >
                    <Pencil className="mr-1.5 h-3.5 w-3.5" />
                    {t('common.edit')}
                  </Button>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Modal Tambah / Ubah Klien */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[90svh] overflow-y-auto rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('clients.editClient') : t('clients.addClient')}
            </DialogTitle>
            <DialogDescription>{t('clients.subtitle')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="client-name">{t('common.name')} *</Label>
              <Input
                id="client-name"
                required
                aria-invalid={!!fieldErrors.name}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <FieldError message={fieldErrors.name} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="client-contact-name">Attn</Label>
                <Input
                  id="client-contact-name"
                  aria-invalid={!!fieldErrors.contactName}
                  value={form.contactName}
                  onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))}
                />
                <FieldError message={fieldErrors.contactName} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="client-contact-phone">{t('clients.contactPhone')}</Label>
                <Input
                  id="client-contact-phone"
                  aria-invalid={!!fieldErrors.contactPhone}
                  value={form.contactPhone}
                  onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))}
                />
                <FieldError message={fieldErrors.contactPhone} />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="client-fax">{t('settings.billing.fax')}</Label>
                <Input
                  id="client-fax"
                  maxLength={64}
                  aria-invalid={!!fieldErrors.fax}
                  value={form.fax}
                  onChange={(e) => setForm((f) => ({ ...f, fax: e.target.value }))}
                />
                <FieldError message={fieldErrors.fax} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="client-contact-email">{t('clients.contactEmail')}</Label>
                <Input
                  id="client-contact-email"
                  type="email"
                  aria-invalid={!!fieldErrors.contactEmail}
                  value={form.contactEmail}
                  onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))}
                />
                <FieldError message={fieldErrors.contactEmail} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="client-billing-address">{t('clients.billingAddress')}</Label>
              <Textarea
                id="client-billing-address"
                rows={2}
                value={form.billingAddress}
                onChange={(e) => setForm((f) => ({ ...f, billingAddress: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="client-default-currency">{t('clients.defaultCurrency')}</Label>
              <Select
                value={form.defaultCurrency}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, defaultCurrency: v as Currency }))
                }
              >
                <SelectTrigger id="client-default-currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={fieldErrors.defaultCurrency} />
            </div>
            {editing && (
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.isActive}
                  onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v }))}
                />
                {t('common.active')}
              </label>
            )}
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setDialogOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                disabled={save.isPending || !form.name}
              >
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('common.confirmDeleteBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
