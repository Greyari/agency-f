/**
 * ============================================================================
 * @file JobOrderFormPage.tsx
 * @description Halaman formulir penuh untuk membuat Job Order baru (`/job-orders/new`)
 *              atau menyunting Job Order yang sudah ada (`/job-orders/:id/edit`),
 *              menggantikan modal formulir besar dengan tata letak terstruktur:
 *              1. Kapal Utama & Tongkang (`Vessel & Tug/Barge`)
 *              2. Klien & Subjek Panggilan (`Client & Subject`)
 *              3. Jadwal & Lokasi (`Schedule & Location`)
 *              4. Tim PIC & Mata Uang (`Team PIC & Currency`)
 *              5. Catatan Operasional (`Notes`)
 *
 * ALUR KERJA (JOB ORDER FORM PAGE FLOW):
 * 1. Membaca parameter `:id` (mode edit) atau `?status=` (mode buat baru).
 * 2. Pada mode edit, memuat detail dari `GET /job-orders/{id}` (menampilkan
 *    `<NotFoundPage />` bila 404) lalu merender sub-komponen `JobOrderFormBody`
 *    yang terkunci pada `key={jobOrder.id}`.
 * 3. Melacak perubahan belum disimpan (`useDirty` + `beforeunload` + `<AlertDialog>`).
 * 4. Mengirim `POST /job-orders` atau `PUT /job-orders/{id}` lalu mengarahkan ke
 *    halaman detail `/job-orders/{id}`.
 * ============================================================================
 */

import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import { toast } from 'sonner'
import { Anchor, Calendar, FileText, Save, Ship, Users } from 'lucide-react'
import { api } from '@/api/client'
import { CURRENCIES, type Currency } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { toDateTimeLocal } from '@/lib/format'
import { clientLookup, picLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import type { AgencyVessel, CallType, Client, JobOrder, Paginated } from '@/types'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import NotFoundPage from '@/pages/errors/NotFoundPage'

// ============================================================================
// 1. DEFINISI TIPE DATA, KONSTANTA & HELPERS (TYPES & PAYLOAD BUILDER)
// ============================================================================

const activeClientLookup = clientLookup(true)

const CALL_TYPES: CallType[] = ['in', 'out', 'in_out', 'shifting']

const CALL_TYPE_LABELS: Record<CallType, string> = {
  in: 'In',
  out: 'Out',
  in_out: 'In & Out',
  shifting: 'Shifting',
}

type Form = {
  agencyVesselId: string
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

/** Mengonversi teks/angka GR menjadi nilai numerik untuk kalkulasi gabungan Tug + Barge. */
function parseGrNumber(value?: string | null): number {
  if (!value) return 0
  const num = Number(String(value).replace(/[^0-9.]/g, ''))
  return Number.isFinite(num) ? num : 0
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

/** Membangun state form awal dari job order eksisting atau kosong untuk pembuatan baru. */
function buildInitialForm(jo: JobOrder | null): Form {
  if (!jo) {
    return {
      agencyVesselId: '',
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
  }
  return {
    agencyVesselId: jo.vessel?.id ?? '',
    vesselName: jo.vessel_name,
    flag: jo.vessel?.flag ?? '',
    grt: jo.vessel?.grt ?? '',
    secondaryVesselId: jo.secondary_vessel_id ?? '',
    secondaryVesselName: jo.secondary_vessel_name ?? jo.secondary_vessel?.name ?? '',
    callType: jo.call_type ?? '',
    subject: jo.subject ?? '',
    ownerId: jo.owner_id ?? '',
    ownerName: jo.owner_name ?? '',
    eta: jo.eta ?? '',
    etd: jo.etd ?? '',
    ata: toDateTimeLocal(jo.ata),
    atd: toDateTimeLocal(jo.atd),
    location: jo.location ?? '',
    superintendent: jo.superintendent ?? '',
    marketingPicId: jo.marketing_pic_id ? String(jo.marketing_pic_id) : '',
    opsPicId: jo.ops_pic_id ? String(jo.ops_pic_id) : '',
    currency: jo.currency,
    notes: jo.notes ?? '',
  }
}

/** Mengonversi state formulir menjadi payload camelCase API `/job-orders`. */
const toPayload = (f: Form) => ({
  ...(f.agencyVesselId ? { agencyVesselId: f.agencyVesselId } : {}),
  vesselName: f.vesselName,
  flag: f.flag,
  grt: f.grt,
  secondaryVesselId: f.secondaryVesselId || null,
  secondaryVesselName: f.secondaryVesselName.trim() || null,
  callType: f.callType || null,
  subject: f.subject.trim() || null,
  ownerId: f.ownerId || null,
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

const isNotFound = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 404

// ============================================================================
// 2. SUB-KOMPONEN FORMULIR TERSTRUKTUR (FORM BODY)
// ============================================================================

/**
 * Merender 5 kartu seksi formulir Job Order beserta sticky action bar dan guard perubahan.
 */
function JobOrderFormBody({
  editing,
  initialStatus,
}: {
  editing: JobOrder | null
  initialStatus: string
}) {
  // --- A. State & Lookup ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const navigate = useNavigate()
  const qc = useQueryClient()

  const [form, setForm] = useState<Form>(() => buildInitialForm(editing))
  const [vesselMode, setVesselMode] = useState<'single' | 'tug_barge'>(() =>
    editing?.secondary_vessel_id || editing?.secondary_vessel_name ? 'tug_barge' : 'single',
  )
  const [autoFilledFromVessel, setAutoFilledFromVessel] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [confirmLeave, setConfirmLeave] = useState(false)
  const dirty = useDirty(true, form)

  const currencyLocked =
    !!editing && ((editing.items_count ?? 0) > 0 || (editing.invoices_count ?? 0) > 0)

  // [Tahap 1] Aktifkan peringatan browser saat tab ditutup dengan perubahan belum disimpan
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  // [Tahap 2] Muat daftar kapal aktif untuk pemilih tongkang / kapal kedua
  const {
    data: vessels = [],
    isLoading: vesselsLoading,
    isError: vesselsError,
    refetch: refetchVessels,
  } = useQuery({
    queryKey: ['vessels', 'active-options'],
    queryFn: async () =>
      (await api.get<{ data: AgencyVessel[] }>('/vessels', { params: { activeOnly: 1 } }))
        .data.data,
  })

  const vesselOptions = useMemo(
    () =>
      vessels.map((v) => ({
        value: v.id,
        label: v.name,
        description:
          [
            v.flag,
            v.grt ? `GR ${v.grt}` : null,
            v.default_client?.name ?? null,
            v.trade_type === 'domestic' ? 'Domestic' : null,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
      })),
    [vessels],
  )

  // Muat rincian Company (Bill To) terpilih untuk pratinjau To: & Attn:
  const { data: selectedClient } = useQuery({
    queryKey: ['clients', 'selected-preview', form.ownerId],
    enabled: Boolean(form.ownerId),
    queryFn: async () => {
      const { data } = await api.get<Paginated<Client>>('/clients', {
        params: { ids: [form.ownerId], perPage: 1 },
      })
      return data.data[0] ?? null
    },
  })

  const selectedPrimaryVessel = useMemo(
    () => vessels.find((v) => v.id === form.agencyVesselId) ?? null,
    [vessels, form.agencyVesselId],
  )

  const selectedSecondaryVessel = useMemo(
    () =>
      vessels.find((v) => v.id === form.secondaryVesselId) ??
      editing?.secondary_vessel ??
      null,
    [vessels, form.secondaryVesselId, editing],
  )

  const combinedGr = useMemo(() => {
    const primary = parseGrNumber(selectedPrimaryVessel?.grt_numeric ?? form.grt)
    const secondary =
      vesselMode === 'tug_barge'
        ? parseGrNumber(selectedSecondaryVessel?.grt_numeric ?? selectedSecondaryVessel?.grt)
        : 0
    return primary + secondary
  }, [selectedPrimaryVessel, form.grt, vesselMode, selectedSecondaryVessel])

  const clientPreview = selectedClient ?? selectedPrimaryVessel?.default_client ?? null

  // --- B. Mutasi Simpan & Navigasi ---
  // [Tahap 3] Kirim payload ke POST /job-orders atau PUT /job-orders/{id}
  const save = useMutation({
    mutationFn: async () => {
      if (editing) {
        const res = await api.put<{ data: JobOrder }>(`/job-orders/${editing.id}`, toPayload(form))
        return res.data.data
      }
      const res = await api.post<{ data: JobOrder }>('/job-orders', {
        ...toPayload(form),
        status: initialStatus,
      })
      return res.data.data
    },
    onSuccess: (saved) => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['job-orders'] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
      navigate(`/job-orders/${saved.id}`, { replace: true })
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const backPath = editing
    ? `/job-orders/${editing.id}`
    : `/job-orders?status=${initialStatus}`

  const handleCancel = () => {
    if (dirty) {
      setConfirmLeave(true)
      return
    }
    navigate(backPath)
  }

  const autoSubjectPreview = composeAutoSubject(
    form.vesselName,
    form.secondaryVesselName,
    form.callType,
  )

  const breadcrumbs = editing
    ? [
        { label: t('nav.dashboard'), to: '/dashboard' },
        { label: t('board.title'), to: `/job-orders?status=${editing.status}` },
        {
          label: `${editing.jo_number} (${editing.vessel_name})`,
          to: `/job-orders/${editing.id}`,
        },
        { label: t('common.edit') },
      ]
    : [
        { label: t('nav.dashboard'), to: '/dashboard' },
        { label: t('board.title'), to: `/job-orders?status=${initialStatus}` },
        { label: t('board.newCall') },
      ]

  // --- C. Render Halaman Formulir Terstruktur ---
  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        breadcrumbs={breadcrumbs}
        backTo={backPath}
        title={editing ? t('board.editCall') : t('board.newCall')}
        subtitle={
          editing
            ? t('board.vesselEditedElsewhere')
            : isId
              ? 'Lengkapi informasi kapal, klien, jadwal kedatangan, dan tim PIC.'
              : 'Complete vessel details, client, call schedule, and assigned PIC team.'
        }
        badge={
          editing ? (
            <Badge variant="outline" className="rounded-full font-mono text-xs text-gold-text">
              {editing.jo_number}
            </Badge>
          ) : (
            <Badge variant="secondary" className="rounded-full text-xs">
              {t(`board.${initialStatus}`)}
            </Badge>
          )
        }
      />

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        {/* Seksi 1: Kapal Utama & Mode Tug/Barge */}
        <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
            <div className="flex items-center gap-2">
              <Ship className="size-4 text-gold-text" />
              <h2 className="text-base font-semibold text-foreground">
                {isId ? '1. Kapal Utama & Mode Tug/Barge' : '1. Vessel & Tug/Barge Mode'}
              </h2>
            </div>

            {/* Pengalih Mode: 1 Vessel | 2 Vessels (Tug + Barge) */}
            <div
              className="inline-flex rounded-full border border-border bg-muted/60 p-0.5"
              role="group"
              aria-label={isId ? 'Mode Kapal' : 'Vessel Mode'}
            >
              <button
                type="button"
                onClick={() => {
                  setVesselMode('single')
                  setForm((f) => ({
                    ...f,
                    secondaryVesselId: '',
                    secondaryVesselName: '',
                  }))
                }}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                  vesselMode === 'single'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t('board.singleVesselMode')}
              </button>
              <button
                type="button"
                onClick={() => setVesselMode('tug_barge')}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                  vesselMode === 'tug_barge'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t('board.tugBargeMode')}
              </button>
            </div>
          </div>

          {!editing && (
            <div className="grid gap-2 rounded-xl border border-border/70 bg-muted/30 p-3.5">
              <Label>
                {isId
                  ? 'Pilih Kapal Terdaftar (opsional — otomatis mengisi Company Bill To)'
                  : 'Pick Registered Vessel (optional — auto-fills default Company Bill To)'}
              </Label>
              <SearchableSelect
                aria-label={isId ? 'Pilih Kapal Terdaftar' : 'Pick Registered Vessel'}
                placeholder={
                  isId
                    ? 'Cari kapal terdaftar atau isi manual di bawah…'
                    : 'Search registered vessel or enter manually below…'
                }
                clearable
                options={vesselOptions}
                isLoading={vesselsLoading}
                isError={vesselsError}
                onRetry={() => void refetchVessels()}
                value={form.agencyVesselId || null}
                onChange={(v) => {
                  const picked = vessels.find((item) => item.id === v) ?? null
                  if (!picked) {
                    setAutoFilledFromVessel(null)
                    setForm((f) => ({ ...f, agencyVesselId: '' }))
                    return
                  }
                  setAutoFilledFromVessel(picked.default_client ? picked.name : null)
                  setForm((f) => ({
                    ...f,
                    agencyVesselId: picked.id,
                    vesselName: picked.name,
                    flag: picked.flag ?? '',
                    grt: picked.grt ?? '',
                    ownerId: picked.default_client_id ?? f.ownerId,
                    ownerName: picked.default_client?.name ?? f.ownerName,
                    currency:
                      f.currency === 'auto' && picked.default_client?.default_currency
                        ? picked.default_client.default_currency
                        : f.currency,
                  }))
                }}
              />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="grid gap-2">
              <Label htmlFor="jo-vessel">
                {vesselMode === 'tug_barge'
                  ? isId
                    ? 'Tug / Kapal Penarik *'
                    : 'Primary Vessel / Tug *'
                  : `${t('board.vessel')} *`}
              </Label>
              <Input
                id="jo-vessel"
                required
                disabled={!!editing}
                value={form.vesselName}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    agencyVesselId: '',
                    vesselName: e.target.value,
                  }))
                }
              />
              <FieldError message={fieldErrors.vesselName} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-flag">{t('board.flag')}</Label>
              <Input
                id="jo-flag"
                disabled={!!editing}
                value={form.flag}
                onChange={(e) => setForm((f) => ({ ...f, flag: e.target.value }))}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-grt">{t('board.grt')}</Label>
              <Input
                id="jo-grt"
                disabled={!!editing}
                placeholder="e.g. 5420"
                value={form.grt}
                onChange={(e) => setForm((f) => ({ ...f, grt: e.target.value }))}
              />
            </div>

            {vesselMode === 'tug_barge' && (
              <>
                <div className="grid gap-2 sm:col-span-2">
                  <Label>
                    {isId
                      ? 'Tongkang / Kapal Kedua (Towed Barge) *'
                      : 'Towed Barge / Secondary Vessel *'}
                  </Label>
                  <SearchableSelect
                    aria-label={isId ? 'Tongkang / Kapal Kedua' : 'Towed Barge / Secondary Vessel'}
                    placeholder={isId ? 'Pilih tongkang / barge…' : 'Select towed barge…'}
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

                <div className="flex flex-col justify-center rounded-xl border border-border bg-muted/40 px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {t('board.combinedGrt')}
                  </span>
                  <span className="mt-0.5 font-mono text-base font-bold text-foreground tabular-nums">
                    {combinedGr > 0 ? `${combinedGr.toLocaleString()} GR` : '—'}
                  </span>
                </div>
              </>
            )}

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
          </div>
        </section>

        {/* Seksi 2: Company (Bill To) & Subjek */}
        <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center gap-2 border-b border-border/60 pb-3">
            <Anchor className="size-4 text-gold-text" />
            <h2 className="text-base font-semibold text-foreground">
              {isId ? '2. Company (Bill To) & Subjek Dokumen' : '2. Company (Bill To) & Subject'}
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>{t('board.client')}</Label>
              <SearchableSelect
                {...activeClientLookup}
                aria-label={t('board.client')}
                placeholder={t('board.noClient')}
                clearable
                value={form.ownerId || null}
                onChange={(v, option) => {
                  setAutoFilledFromVessel(null)
                  setForm((f) => ({
                    ...f,
                    ownerId: v ?? '',
                    ownerName: option?.label ?? '',
                  }))
                }}
              />
              {autoFilledFromVessel && form.ownerId && (
                <p className="text-xs font-medium text-foreground/80">
                  {t('board.autoFilledFromVessel')} ({autoFilledFromVessel})
                </p>
              )}
              {clientPreview && (
                <div className="space-y-0.5 rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  <p>
                    <span className="font-semibold text-foreground">To:</span>{' '}
                    {clientPreview.billing_address || clientPreview.name}
                  </p>
                  <p>
                    <span className="font-semibold text-foreground">Attn:</span>{' '}
                    {clientPreview.contact_name || '—'}
                  </p>
                </div>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-subject">{t('invoices.subject')}</Label>
              <Input
                id="jo-subject"
                maxLength={255}
                placeholder={
                  autoSubjectPreview ||
                  (isId
                    ? 'Terisi otomatis dari kapal & call type'
                    : 'Auto-composed from vessel & call type')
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
          </div>
        </section>

        {/* Seksi 3: Jadwal & Lokasi */}
        <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center gap-2 border-b border-border/60 pb-3">
            <Calendar className="size-4 text-gold-text" />
            <h2 className="text-base font-semibold text-foreground">
              {isId ? '3. Jadwal & Lokasi Pelabuhan' : '3. Schedule & Location'}
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="grid gap-2">
              <Label htmlFor="jo-eta">{t('board.eta')}</Label>
              <Input
                id="jo-eta"
                type="date"
                value={form.eta}
                onChange={(e) => setForm((f) => ({ ...f, eta: e.target.value }))}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-etd">{t('board.etd')}</Label>
              <Input
                id="jo-etd"
                type="date"
                value={form.etd}
                onChange={(e) => setForm((f) => ({ ...f, etd: e.target.value }))}
              />
              <FieldError message={fieldErrors.etd} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-location">{t('board.location')}</Label>
              <Input
                id="jo-location"
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-ata">{t('board.ata')}</Label>
              <Input
                id="jo-ata"
                type="datetime-local"
                value={form.ata}
                onChange={(e) => setForm((f) => ({ ...f, ata: e.target.value }))}
              />
              <FieldError message={fieldErrors.ata} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-atd">{t('board.atd')}</Label>
              <Input
                id="jo-atd"
                type="datetime-local"
                value={form.atd}
                onChange={(e) => setForm((f) => ({ ...f, atd: e.target.value }))}
              />
              <FieldError message={fieldErrors.atd} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="jo-superintendent">{t('board.superintendent')}</Label>
              <Input
                id="jo-superintendent"
                value={form.superintendent}
                onChange={(e) => setForm((f) => ({ ...f, superintendent: e.target.value }))}
              />
            </div>
          </div>
        </section>

        {/* Seksi 4: Tim PIC & Mata Uang */}
        <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center gap-2 border-b border-border/60 pb-3">
            <Users className="size-4 text-gold-text" />
            <h2 className="text-base font-semibold text-foreground">
              {isId ? '4. Tim PIC & Mata Uang' : '4. Team PIC & Currency'}
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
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
          </div>

          {editing?.pic_internal && (
            <p className="text-xs text-muted-foreground">
              {t('board.legacyPic')}: {editing.pic_internal}
            </p>
          )}
        </section>

        {/* Seksi 5: Catatan */}
        <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center gap-2 border-b border-border/60 pb-3">
            <FileText className="size-4 text-gold-text" />
            <h2 className="text-base font-semibold text-foreground">
              {isId ? '5. Catatan Operasional' : '5. Notes'}
            </h2>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="jo-notes">{t('common.notes')}</Label>
            <Textarea
              id="jo-notes"
              rows={3}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>
        </section>

        {/* Footer Aksi */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="text-xs text-muted-foreground">
            {dirty
              ? isId
                ? 'Ada perubahan yang belum disimpan'
                : 'Unsaved changes'
              : isId
                ? 'Siap disimpan'
                : 'Ready to save'}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={handleCancel}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              className="rounded-full bg-primary px-5 font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
              disabled={save.isPending || !form.vesselName.trim()}
            >
              <Save className="mr-1.5 size-4" />
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      </form>

      {/* Dialog Konfirmasi Perubahan Belum Disimpan */}
      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.unsavedTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('common.unsavedBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">
              {t('common.keepEditing')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => navigate(backPath)}
            >
              {t('common.discardChanges')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (JOB ORDER FORM PAGE)
// ============================================================================

/**
 * Halaman pembuat dan penyunting Job Order (`/job-orders/new` dan `/job-orders/:id/edit`).
 */
export default function JobOrderFormPage() {
  const { id } = useParams<{ id?: string }>()
  const [params] = useSearchParams()
  const isEdit = Boolean(id)
  const initialStatus = params.get('status') ?? 'enquiry'

  // [Tahap 1] Bila mode edit, muat data Job Order dari API
  const {
    data: jobOrder,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['job-orders', 'detail', id ?? ''],
    enabled: isEdit,
    queryFn: async () => (await api.get<{ data: JobOrder }>(`/job-orders/${id}`)).data.data,
    retry: (count, e) => !isNotFound(e) && count < 1,
  })

  if (isEdit && isError && isNotFound(error)) {
    return <NotFoundPage />
  }

  if (isEdit && isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </div>
    )
  }

  if (isEdit && (isError || !jobOrder)) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-card p-6 shadow-2xs">
        <QueryError onRetry={() => void refetch()} />
      </div>
    )
  }

  return (
    <JobOrderFormBody
      key={jobOrder?.id ?? 'new'}
      editing={jobOrder ?? null}
      initialStatus={initialStatus}
    />
  )
}
