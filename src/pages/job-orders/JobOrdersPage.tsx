/**
 * ============================================================================
 * @file JobOrdersPage.tsx
 * @description Halaman papan operasional Job Order dengan tab status lifecycle
 *              (`enquiry`, `ongoing`, `departed`, `lost`), pencarian, tabel
 *              responsif (`<ResponsiveTable>`), dukungan kapal kedua / tongkang
 *              (`secondary_vessel_id`), jenis call (`call_type`), subjek otomatis
 *              (`subject`), modal detail & follow-up, serta formulir Tambah/Ubah.
 *
 * ALUR KERJA (JOB ORDERS BOARD FLOW):
 * 1. Membaca parameter status dari URL (`?status=...`) dan memuat daftar job order
 *    terpaginasi via `GET /job-orders`.
 * 2. Merender tab filter status + bilah pencarian pill dan `<ResponsiveTable>`
 *    (tabel penuh di desktop, kartu bertumpuk di mobile).
 * 3. Mengelola pembuatan/pembaruan job order lewat `<Dialog dirty={dirty}>`
 *    dengan selector kapal kedua/tongkang, `call_type`, pratinjau `subject`
 *    otomatis, serta penguncian mata uang bila sudah memiliki item/invoice.
 * 4. Mengelola transisi status kapal (`ongoing`, `departed`, `lost`) dan catatan
 *    tindak lanjut (`follow-ups`) melalui modal detail.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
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
import { CURRENCIES, type Currency } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatDate, formatDateTime, toDateTimeLocal } from '@/lib/format'
import { picNames } from '@/lib/jobOrders'
import { clientLookup, picLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { AgencyVessel, CallType, JobOrder, Paginated } from '@/types'
import BillingStatusBadge from '@/components/BillingStatusBadge'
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
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { QueryError } from '@/components/ui/query-error'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA, KONSTANTA & HELPERS (TYPES & PAYLOAD BUILDER)
// ============================================================================

// Module-level so the option source keeps one identity across renders.
const activeClientLookup = clientLookup(true)

const CALL_TYPES: CallType[] = ['in', 'out', 'in_out', 'shifting']

const CALL_TYPE_LABELS: Record<CallType, string> = {
  in: 'In',
  out: 'Out',
  in_out: 'In & Out',
  shifting: 'Shifting',
}

/** Menyusun pratinjau `subject` otomatis yang identik dengan `JobOrder::composeSubject()`. */
function composeAutoSubject(
  vesselName: string,
  secondaryVesselName: string,
  callType: CallType | '',
): string {
  const primary = vesselName.trim()
  if (!primary) return ''
  const secondary = secondaryVesselName.trim()
  const base = secondary ? `${primary} / ${secondary}` : primary
  const label = callType ? CALL_TYPE_LABELS[callType] : ''
  return label ? `${base} (${label})` : base
}

type Form = {
  vesselName: string
  flag: string
  grt: string
  secondaryVesselId: string
  secondaryVesselName: string
  callType: CallType | ''
  subject: string
  ownerId: string
  ownerName: string
  eta: string
  etd: string
  ata: string
  atd: string
  location: string
  superintendent: string
  marketingPicId: string
  opsPicId: string
  currency: Currency | 'auto'
  notes: string
}

const emptyForm: Form = {
  vesselName: '',
  flag: '',
  grt: '',
  secondaryVesselId: '',
  secondaryVesselName: '',
  callType: '',
  subject: '',
  ownerId: '',
  ownerName: '',
  eta: '',
  etd: '',
  ata: '',
  atd: '',
  location: '',
  superintendent: '',
  marketingPicId: '',
  opsPicId: '',
  currency: 'auto',
  notes: '',
}

/**
 * Mengonversi state form ke payload API (`auto` dihilangkan saat create, datetime menjadi UTC ISO).
 */
const toPayload = (f: Form) => ({
  vesselName: f.vesselName,
  flag: f.flag,
  grt: f.grt,
  secondaryVesselId: f.secondaryVesselId || null,
  secondaryVesselName: f.secondaryVesselName.trim() || null,
  callType: f.callType || null,
  subject: f.subject.trim() || null,
  ownerId: f.ownerId,
  ownerName: f.ownerName,
  eta: f.eta,
  etd: f.etd,
  ata: f.ata ? new Date(f.ata).toISOString() : null,
  atd: f.atd ? new Date(f.atd).toISOString() : null,
  location: f.location,
  superintendent: f.superintendent,
  notes: f.notes,
  marketingPicId: f.marketingPicId ? Number(f.marketingPicId) : null,
  opsPicId: f.opsPicId ? Number(f.opsPicId) : null,
  ...(f.currency === 'auto' ? {} : { currency: f.currency }),
})

// ============================================================================
// 2. KOMPONEN UTAMA (JOB ORDERS PAGE)
// ============================================================================

/**
 * Mengelola papan operasional job order, filter status, pencatatan tindak lanjut,
 * serta form pembuatan/pembaruan panggilan kapal & tongkang.
 */
export default function JobOrdersPage() {
  // --- A. State, Kapabilitas & Query Data ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const canWrite = useCan('joborders.manage')
  const canInvoice = useCan('invoices.manage')
  const canDelete = useCan('joborders.delete')

  const [status, setStatus] = useState(params.get('status') ?? 'enquiry')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')

  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState<Form>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [editing, setEditing] = useState<JobOrder | null>(null)
  const [deleting, setDeleting] = useState<JobOrder | null>(null)
  const [detail, setDetail] = useState<JobOrder | null>(null)
  const [followUpNote, setFollowUpNote] = useState('')
  const dirty = useDirty(dialogOpen, form)

  // Same rule as the API (JobOrder::currencyLocked): the currency is fixed once the job order has a job sheet item or an invoice.
  const currencyLocked =
    !!editing && ((editing.items_count ?? 0) > 0 || (editing.invoices_count ?? 0) > 0)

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

  // [Tahap 2] Muat daftar kapal aktif untuk pemilih tongkang / kapal kedua saat modal terbuka
  const {
    data: vessels = [],
    isLoading: vesselsLoading,
    isError: vesselsError,
    refetch: refetchVessels,
  } = useQuery({
    queryKey: ['vessels', 'active-options'],
    enabled: dialogOpen,
    queryFn: async () =>
      (await api.get<{ data: AgencyVessel[] }>('/vessels', { params: { activeOnly: 1 } }))
        .data.data,
  })

  const vesselOptions = useMemo(
    () =>
      vessels.map((v) => ({
        value: v.id,
        label: v.name,
        description: [
          v.flag,
          v.grt ? `GRT ${v.grt}` : null,
          v.trade_type === 'domestic' ? 'Domestic' : null,
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
      })),
    [vessels],
  )

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
  }

  // --- B. Mutasi CRUD, Status Lifecycle & Follow-up ---
  // [Tahap 3] Simpan job order baru atau perubahan (status berubah lewat tombol lifecycle khusus)
  const save = useMutation({
    mutationFn: async () => {
      if (editing) {
        await api.put(`/job-orders/${editing.id}`, toPayload(form))
        return
      }
      await api.post('/job-orders', { ...toPayload(form), status })
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDialogOpen(false)
      setEditing(null)
      setForm(emptyForm)
      invalidate()
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  // [Tahap 4] Hapus job order jika belum memiliki item job sheet atau invoice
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

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setFieldErrors({})
    setDialogOpen(true)
  }

  const openEdit = (jo: JobOrder) => {
    setDetail(null)
    // The detail copy can be stale: an item added on the job sheet page fixes the currency (items_count), and only the
    // list is refetched. Start from the refreshed row.
    const c = rows.find((r) => r.id === jo.id) ?? jo
    setEditing(c)
    setFieldErrors({})
    setForm({
      vesselName: c.vessel_name,
      flag: c.vessel?.flag ?? '',
      grt: c.vessel?.grt ?? '',
      secondaryVesselId: c.secondary_vessel_id ?? '',
      secondaryVesselName: c.secondary_vessel_name ?? c.secondary_vessel?.name ?? '',
      callType: c.call_type ?? '',
      subject: c.subject ?? '',
      ownerId: c.owner_id ?? '',
      ownerName: c.owner_name ?? '',
      eta: c.eta ?? '',
      etd: c.etd ?? '',
      ata: toDateTimeLocal(c.ata),
      atd: toDateTimeLocal(c.atd),
      location: c.location ?? '',
      superintendent: c.superintendent ?? '',
      marketingPicId: c.marketing_pic_id ? String(c.marketing_pic_id) : '',
      opsPicId: c.ops_pic_id ? String(c.ops_pic_id) : '',
      currency: c.currency,
      notes: c.notes ?? '',
    })
    setDialogOpen(true)
  }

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

  // The builder needs the job sheet, which the job order's own page shows: open it there with the builder up.
  const goCreateInvoice = (call: JobOrder) => navigate(`/job-orders/${call.id}?newInvoice=1`)

  const autoSubjectPreview = composeAutoSubject(
    form.vesselName,
    form.secondaryVesselName,
    form.callType,
  )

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
  ]

  // --- D. Render Antarmuka Papan Job Order ---
  return (
    <div className="space-y-5">
      {/* Header Halaman */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
            {t('board.title')}
          </h1>
          {data && (
            <p className="text-xs text-muted-foreground tabular-nums sm:text-sm">
              {t('common.total', { count: data.total })}
            </p>
          )}
        </div>
        {canWrite && (
          <Button
            onClick={openCreate}
            className="h-9 self-start rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600 sm:self-auto"
          >
            <Plus className="mr-1.5 size-4" /> {t('board.newCall')}
          </Button>
        )}
      </div>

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
          onRowClick={(c) => setDetail(c)}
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

      {/* Modal Tambah / Ubah Job Order */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[92svh] overflow-y-auto rounded-2xl sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? t('board.editCall') : t('board.newCall')}</DialogTitle>
            {editing && <DialogDescription>{t('board.vesselEditedElsewhere')}</DialogDescription>}
          </DialogHeader>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            <div className="grid gap-2">
              <Label>{t('board.vessel')} *</Label>
              <Input
                required
                disabled={!!editing}
                value={form.vesselName}
                onChange={(e) => setForm((f) => ({ ...f, vesselName: e.target.value }))}
              />
              <FieldError message={fieldErrors.vesselName} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.client')}</Label>
              <SearchableSelect
                {...activeClientLookup}
                aria-label={t('board.client')}
                placeholder={t('board.noClient')}
                clearable
                value={form.ownerId || null}
                onChange={(v, option) =>
                  setForm((f) => ({
                    ...f,
                    ownerId: v ?? '',
                    ownerName: option?.label ?? '',
                  }))
                }
              />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.flag')}</Label>
              <Input
                disabled={!!editing}
                value={form.flag}
                onChange={(e) => setForm((f) => ({ ...f, flag: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.grt')}</Label>
              <Input
                disabled={!!editing}
                value={form.grt}
                onChange={(e) => setForm((f) => ({ ...f, grt: e.target.value }))}
              />
            </div>

            {/* Pasangan Tug + Barge, Jenis Call & Subjek Otomatis */}
            <div className="grid gap-2">
              <Label>
                {isId ? 'Tongkang / Kapal Kedua (Towed Barge)' : 'Towed Barge / Secondary Vessel'}
              </Label>
              <SearchableSelect
                aria-label={
                  isId ? 'Tongkang / Kapal Kedua' : 'Towed Barge / Secondary Vessel'
                }
                placeholder={isId ? 'Opsional — pilih tongkang…' : 'Optional — select barge…'}
                clearable
                options={vesselOptions}
                isLoading={vesselsLoading}
                isError={vesselsError}
                onRetry={() => void refetchVessels()}
                value={form.secondaryVesselId || null}
                onChange={(v, option) =>
                  setForm((f) => ({
                    ...f,
                    secondaryVesselId: v ?? '',
                    secondaryVesselName: option?.label ?? '',
                  }))
                }
              />
              <FieldError message={fieldErrors.secondaryVesselId} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-call-type">
                {isId ? 'Jenis Pergerakan (Call Type)' : 'Call Movement Type'}
              </Label>
              <Select
                value={form.callType || '__none__'}
                onValueChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    callType: v === '__none__' ? '' : (v as CallType),
                  }))
                }
              >
                <SelectTrigger id="jo-call-type" aria-label="Call Movement Type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">—</SelectItem>
                  {CALL_TYPES.map((ct) => (
                    <SelectItem key={ct} value={ct}>
                      {CALL_TYPE_LABELS[ct]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={fieldErrors.callType} />
            </div>

            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="jo-subject">{t('invoices.subject')}</Label>
              <Input
                id="jo-subject"
                maxLength={255}
                placeholder={
                  autoSubjectPreview ||
                  (isId ? 'Terisi otomatis dari kapal & call type' : 'Auto-composed from vessel & call type')
                }
                value={form.subject}
                onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
              />
              {!form.subject && autoSubjectPreview && (
                <p className="text-xs text-muted-foreground">
                  {isId ? 'Pratinjau otomatis:' : 'Auto preview:'}{' '}
                  <span className="font-medium text-foreground">{autoSubjectPreview}</span>
                </p>
              )}
              <FieldError message={fieldErrors.subject} />
            </div>

            <div className="grid gap-2">
              <Label>{t('board.eta')}</Label>
              <Input
                type="date"
                value={form.eta}
                onChange={(e) => setForm((f) => ({ ...f, eta: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.etd')}</Label>
              <Input
                type="date"
                value={form.etd}
                onChange={(e) => setForm((f) => ({ ...f, etd: e.target.value }))}
              />
              <FieldError message={fieldErrors.etd} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.location')}</Label>
              <Input
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.superintendent')}</Label>
              <Input
                value={form.superintendent}
                onChange={(e) => setForm((f) => ({ ...f, superintendent: e.target.value }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.marketingPic')}</Label>
              <SearchableSelect
                {...picLookup}
                aria-label={t('board.marketingPic')}
                placeholder={t('board.noPic')}
                clearable
                value={form.marketingPicId || null}
                onChange={(v) => setForm((f) => ({ ...f, marketingPicId: v ?? '' }))}
              />
              <FieldError message={fieldErrors.marketingPicId} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.opsPic')}</Label>
              <SearchableSelect
                {...picLookup}
                aria-label={t('board.opsPic')}
                placeholder={t('board.noPic')}
                clearable
                value={form.opsPicId || null}
                onChange={(v) => setForm((f) => ({ ...f, opsPicId: v ?? '' }))}
              />
              <FieldError message={fieldErrors.opsPicId} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.currency')}</Label>
              <Select
                value={form.currency}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, currency: v as Form['currency'] }))
                }
                disabled={currencyLocked}
              >
                <SelectTrigger aria-label={t('board.currency')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {!editing && <SelectItem value="auto">{t('board.currencyAuto')}</SelectItem>}
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {currencyLocked && (
                <p className="text-xs text-muted-foreground">{t('board.currencyLocked')}</p>
              )}
              <FieldError message={fieldErrors.currency} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.ata')}</Label>
              <Input
                type="datetime-local"
                value={form.ata}
                onChange={(e) => setForm((f) => ({ ...f, ata: e.target.value }))}
              />
              <FieldError message={fieldErrors.ata} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.atd')}</Label>
              <Input
                type="datetime-local"
                value={form.atd}
                onChange={(e) => setForm((f) => ({ ...f, atd: e.target.value }))}
              />
              <FieldError message={fieldErrors.atd} />
            </div>
            {editing?.pic_internal && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {t('board.legacyPic')}: {editing.pic_internal}
              </p>
            )}
            <div className="grid gap-2 sm:col-span-2">
              <Label>{t('common.notes')}</Label>
              <Textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
            <DialogFooter className="pt-2 sm:col-span-2">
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
                disabled={save.isPending || !form.vesselName}
              >
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Detail Job Order: Tindak Lanjut & Transisi Status */}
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
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => openEdit(detail)}
              >
                <Pencil className="mr-1.5 size-4" /> {t('common.edit')}
              </Button>
            )}
            {canInvoice && detail && detail.status !== 'lost' && (
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => goCreateInvoice(detail)}
              >
                <ReceiptText className="mr-1.5 size-4" /> {t('board.createInvoice')}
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
