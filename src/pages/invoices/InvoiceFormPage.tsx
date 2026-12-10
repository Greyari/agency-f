/**
 * ============================================================================
 * @file InvoiceFormPage.tsx
 * @description Halaman penuh (full-page) pembuatan draft invoice baru
 *              (`/invoices/new` & `/invoices/new?jobOrderId=`) dan penyuntingan
 *              draft invoice (`/invoices/:id/edit`). Menggantikan modal kompleks
 *              dengan tata letak 2 kolom (form berseksi di kiri, kartu ringkasan
 *              GRAND TOTAL sticky di kanan) serta `<PageHeader>` breadcrumb.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Resolusi Mode: Jika parameter `:id` ada, memuat detail invoice dari
 *    `GET /invoices/{id}` dan menolak status non-draft secara aman.
 * 2. Muat Ringkasan Billing: Mengambil `GET /job-orders/{jobId}/billing-summary`
 *    (`staleTime: 0`) dan detail job order untuk breadcrumb konteks induk.
 * 3. Pemilihan Baris & Diskon: Memilih item (`remaining`/`amount`/`percent`),
 *    menambah baris diskon, memilih `less_proforma_id` + `advance_deduction`,
 *    lalu menghitung pratinjau total secara presisi menggunakan integer cents.
 * 4. Simpan & Proteksi Unsaved: Mengirim `POST /invoices` atau `PUT /invoices/{id}`,
 *    memetakan galat `lines.N.*`, serta menjaga perubahan belum tersimpan saat batal.
 * ============================================================================
 */

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import { toast } from 'sonner'
import { Info, Plus, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatAmount, formatCurrencyAmount } from '@/lib/format'
import { invalidateInvoices } from '@/lib/invoices'
import { invoicableJobOrderLookup } from '@/lib/lookups'
import { fromCents, percentOfCents, toCents } from '@/lib/money'
import { useDirty } from '@/hooks/use-dirty'
import type { BillingSummary, Invoice, InvoiceType, JobOrder } from '@/types'
import PageHeader from '@/components/PageHeader'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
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
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES, CONSTANTS & HELPERS)
// ============================================================================

const jobOrderLookup = invoicableJobOrderLookup()

const TYPES: InvoiceType[] = ['pre_departure', 'additional', 'proforma']
const DATE_MIN = '1900-01-01'
const DATE_MAX = '2999-12-31'

type Mode = 'remaining' | 'amount' | 'percent'
const MODES: Mode[] = ['remaining', 'amount', 'percent']

interface Pick {
  mode: Mode
  value: string
  description: string
  original: string
  showText: boolean
}

interface Discount {
  key: number
  description: string
  amount: string
}

type SummaryItem = BillingSummary['items'][number]
type Sent = { kind: 'item'; id: string } | { kind: 'discount'; key: number }

interface Built {
  lines: Record<string, unknown>[]
  sent: Sent[]
}

type RowErrors = Record<string, string>

const rowKey = (sent: Sent) => (sent.kind === 'item' ? `item:${sent.id}` : `discount:${sent.key}`)

const isNotFound = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 404

function initialPicks(invoice?: Invoice): Record<string, Pick> {
  const picks: Record<string, Pick> = {}
  for (const line of invoice?.lines ?? []) {
    // Saat edit, baris dimulai dari nominal persis yang tersimpan (bukan mengambil seluruh sisa).
    if (line.job_order_item_id) {
      picks[line.job_order_item_id] = {
        mode: 'amount',
        value: line.amount,
        description: line.description,
        original: line.description,
        showText: false,
      }
    }
  }
  return picks
}

function initialDiscounts(invoice?: Invoice): Discount[] {
  return (invoice?.lines ?? [])
    .filter((line) => line.job_order_item_id === null)
    .map((line, key) => ({
      key,
      description: line.description,
      amount: line.amount.replace(/^-/, ''),
    }))
}

const discountAmount = (value: string) => `-${value.trim().replace(/^[-+]/, '')}`

// ============================================================================
// 2. KOMPONEN WRAPPER RUTE (ROUTE WRAPPER)
// ============================================================================

/**
 * Halaman pembentuk draft invoice baru atau editor draft invoice yang ada.
 */
export default function InvoiceFormPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id?: string }>()
  const [searchParams] = useSearchParams()
  const queryJobOrderId = searchParams.get('jobOrderId') ?? undefined
  const editing = !!id

  const { data: invoice, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['invoice', id],
    enabled: editing,
    retry: (count, e) => !isNotFound(e) && count < 1,
    queryFn: async () => (await api.get<{ data: Invoice }>(`/invoices/${id}`)).data.data,
  })

  if (editing && isError && isNotFound(error)) return <NotFoundPage />

  if (editing && isLoading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-12 w-72 rounded-xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    )
  }

  if (editing && isError) {
    return <QueryError onRetry={() => void refetch()} />
  }

  if (editing && invoice && invoice.status !== 'draft') {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: t('invoices.title'), to: '/invoices' },
            { label: invoice.display_number ?? t('invoices.draftShort'), to: `/invoices/${invoice.id}` },
            { label: t('invoices.builder.editDraft') },
          ]}
          backTo={`/invoices/${invoice.id}`}
          title={t('invoices.builder.nonDraftTitle')}
          subtitle={t('invoices.builder.nonDraftBody')}
        />
        <Card className="rounded-2xl shadow-2xs">
          <CardContent className="flex items-center justify-between gap-4 p-6">
            <p className="text-sm text-muted-foreground">{t('invoices.builder.nonDraftBody')}</p>
            <Button asChild className="rounded-full">
              <Link to={`/invoices/${invoice.id}`}>{t('invoices.builder.viewDetail')}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (editing && invoice) {
    return <InvoiceFormInner key={invoice.id} invoice={invoice} />
  }

  return <InvoiceFormInner key={queryJobOrderId ?? 'new'} jobOrderId={queryJobOrderId} />
}

// ============================================================================
// 3. FORM UTAMA PEMBENTUK INVOICE (MAIN FORM COMPONENT)
// ============================================================================

function InvoiceFormInner({
  jobOrderId,
  invoice,
}: {
  jobOrderId?: string
  invoice?: Invoice
}) {
  // --- A. State & Query Konteks ---
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const editing = !!invoice

  const [pickedJobOrder, setPickedJobOrder] = useState<string | null>(null)
  const [typeChoice, setTypeChoice] = useState<InvoiceType | null>(invoice?.type ?? null)
  const [invoiceDate, setInvoiceDate] = useState(invoice?.invoice_date ?? '')
  const [lessProformaId, setLessProformaId] = useState<string | null>(
    invoice?.less_proforma_id ?? null,
  )
  const [advanceDeduction, setAdvanceDeduction] = useState(invoice?.advance_deduction ?? '')
  const [notes, setNotes] = useState(invoice?.notes ?? '')
  const [picks, setPicks] = useState<Record<string, Pick>>(() => initialPicks(invoice))
  const [discounts, setDiscounts] = useState<Discount[]>(() => initialDiscounts(invoice))
  const [nextDiscountKey, setNextDiscountKey] = useState(() => initialDiscounts(invoice).length)
  const [headerErrors, setHeaderErrors] = useState<FieldErrors>({})
  const [rowErrors, setRowErrors] = useState<Record<string, RowErrors>>({})
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  const dirty = useDirty(true, {
    pickedJobOrder,
    typeChoice,
    invoiceDate,
    lessProformaId,
    advanceDeduction,
    notes,
    picks,
    discounts,
  })

  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const jobId = invoice?.job_order_id ?? jobOrderId ?? pickedJobOrder

  // [Tahap 1] Muat konteks job order bila dibuka dari `?jobOrderId=` untuk breadcrumb induk
  const { data: preselectedJobOrder } = useQuery({
    queryKey: ['job-order', jobOrderId],
    enabled: !!jobOrderId && !invoice,
    queryFn: async () => (await api.get<{ data: JobOrder }>(`/job-orders/${jobOrderId}`)).data.data,
  })

  // [Tahap 2] Muat ringkasan billing terbaru agar sisa nominal item selalu akurat
  const { data: summary, isLoading, isError, refetch } = useQuery({
    queryKey: ['billing-summary', jobId],
    enabled: !!jobId,
    staleTime: 0,
    queryFn: async () =>
      (await api.get<{ data: BillingSummary }>(`/job-orders/${jobId}/billing-summary`)).data.data,
  })

  // --- B. Perhitungan Cents & Event Handlers ---
  const items = summary?.items ?? []
  const currency = summary?.currency ?? invoice?.currency ?? 'USD'
  const hasIssued = (summary?.invoices ?? []).some(
    (i) => i.type !== 'proforma' && i.status !== 'draft' && i.status !== 'void',
  )
  const type: InvoiceType = typeChoice ?? (hasIssued ? 'additional' : 'pre_departure')
  const isProforma = type === 'proforma'
  const proformaOptions = (summary?.invoices ?? []).filter(
    (i) => i.type === 'proforma' && i.status !== 'void' && i.id !== invoice?.id,
  )

  const ownCents = new Map<string, bigint>()
  for (const line of invoice?.lines ?? []) {
    if (line.job_order_item_id) ownCents.set(line.job_order_item_id, toCents(line.amount))
  }
  const leftCents = (item: SummaryItem) => toCents(item.unbilled) + (ownCents.get(item.id) ?? 0n)

  const termCents = (item: SummaryItem, pick: Pick): bigint => {
    if (pick.mode === 'remaining') return leftCents(item)
    if (pick.mode === 'amount') return toCents(pick.value)
    return percentOfCents(toCents(item.billing_amount), pick.value)
  }

  const pickedItems = items.filter((item) => picks[item.id])
  const discountTotal = discounts.reduce(
    (sum, d) => sum + toCents(d.amount.trim().replace(/^[-+]/, '')),
    0n,
  )
  const previewSubtotal =
    pickedItems.reduce((sum, item) => sum + termCents(item, picks[item.id]), 0n) - discountTotal
  const advanceCents =
    !isProforma && advanceDeduction.trim()
      ? toCents(advanceDeduction.trim().replace(/^[-+]/, ''))
      : 0n
  const previewTotal = previewSubtotal - advanceCents

  const incomplete =
    pickedItems.some(
      (item) => picks[item.id].mode !== 'remaining' && toCents(picks[item.id].value) <= 0n,
    ) || discounts.some((d) => toCents(d.amount.trim().replace(/^[-+]/, '')) <= 0n)

  const clearRowErrors = (key: string) =>
    setRowErrors((all) =>
      key in all ? Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)) : all,
    )

  const setPick = (id: string, patch: Partial<Pick>) => {
    setPicks((all) => ({ ...all, [id]: { ...all[id], ...patch } }))
    clearRowErrors(`item:${id}`)
  }

  const toggleItem = (item: SummaryItem, on: boolean) => {
    setPicks((all) => {
      if (!on) return Object.fromEntries(Object.entries(all).filter(([id]) => id !== item.id))
      return {
        ...all,
        [item.id]: { mode: 'remaining', value: '', description: '', original: '', showText: false },
      }
    })
    clearRowErrors(`item:${item.id}`)
  }

  const changeMode = (item: SummaryItem, mode: Mode) => {
    const current = picks[item.id]
    const value =
      mode === 'amount'
        ? current.mode === 'amount'
          ? current.value
          : fromCents(termCents(item, current))
        : mode === 'percent'
          ? current.mode === 'percent'
            ? current.value
            : ''
          : ''
    setPick(item.id, { mode, value })
  }

  const changeJobOrder = (id: string | null) => {
    setPickedJobOrder(id)
    setLessProformaId(null)
    setAdvanceDeduction('')
    setPicks({})
    setDiscounts([])
    setRowErrors({})
    setHeaderErrors({})
  }

  // [Tahap 3] Susun payload baris beserta peta indeksnya untuk pelaporan error
  const build = (): Built => {
    const lines: Record<string, unknown>[] = []
    const sent: Sent[] = []
    for (const item of pickedItems) {
      const pick = picks[item.id]
      lines.push({
        jobOrderItemId: item.id,
        ...(pick.mode === 'amount' ? { amount: pick.value } : {}),
        ...(pick.mode === 'percent' ? { percent: pick.value } : {}),
        ...(pick.description.trim() && pick.description.trim() !== pick.original.trim()
          ? { description: pick.description.trim() }
          : {}),
      })
      sent.push({ kind: 'item', id: item.id })
    }
    for (const d of discounts) {
      lines.push({ description: d.description.trim(), amount: discountAmount(d.amount) })
      sent.push({ kind: 'discount', key: d.key })
    }
    return { lines, sent }
  }

  // [Tahap 4] Simpan draft ke API dan arahkan ke halaman detail
  const save = useMutation({
    mutationFn: async (built: Built) => {
      const body = {
        type,
        invoiceDate: invoiceDate || null,
        lessProformaId: isProforma ? null : lessProformaId || null,
        advanceDeduction: isProforma ? null : advanceDeduction.trim() || null,
        notes: notes.trim() || null,
        lines: built.lines,
      }
      if (invoice) return (await api.put<{ data: Invoice }>(`/invoices/${invoice.id}`, body)).data.data
      return (await api.post<{ data: Invoice }>('/invoices', { jobOrderId: jobId, ...body })).data.data
    },
    onSuccess: (saved) => {
      toast.success(t('common.saved'))
      invalidateInvoices(qc, { invoiceId: saved.id, jobOrderId: saved.job_order_id })
      navigate(`/invoices/${saved.id}`, { replace: true })
    },
    onError: (e, built) => {
      const errors = getFieldErrors(e)
      const rows: Record<string, RowErrors> = {}
      const header: FieldErrors = {}
      for (const [key, message] of Object.entries(errors)) {
        const match = /^lines\.(\d+)\.(\w+)$/.exec(key)
        const sent = match ? built.sent[Number(match[1])] : undefined
        if (match && sent) rows[rowKey(sent)] = { ...rows[rowKey(sent)], [match[2]]: message }
        else header[key] = message
      }
      setRowErrors(rows)
      setHeaderErrors(header)
      setPicks((all) => {
        const next = { ...all }
        for (const [key, row] of Object.entries(rows)) {
          const id = key.startsWith('item:') ? key.slice(5) : null
          if (id && row.description && next[id]) next[id] = { ...next[id], showText: true }
        }
        return next
      })
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const submit = () => {
    setRowErrors({})
    setHeaderErrors({})
    save.mutate(build())
  }

  const canSave = !!jobId && !!summary && !save.isPending && !incomplete
  const otherErrors = Object.entries(headerErrors).filter(
    ([key]) =>
      !['jobOrderId', 'type', 'invoiceDate', 'lessProformaId', 'advanceDeduction', 'notes'].includes(
        key,
      ),
  )

  const backTarget = invoice
    ? `/invoices/${invoice.id}`
    : jobOrderId
      ? `/job-orders/${jobOrderId}`
      : '/invoices'

  const breadcrumbs = invoice
    ? [
        { label: t('invoices.title'), to: '/invoices' },
        {
          label: invoice.display_number ?? t('invoices.draftShort'),
          to: `/invoices/${invoice.id}`,
        },
        { label: t('invoices.builder.editDraft') },
      ]
    : jobOrderId
      ? [
          { label: t('board.title'), to: '/job-orders' },
          {
            label: preselectedJobOrder
              ? `${preselectedJobOrder.jo_number} (${preselectedJobOrder.vessel_name})`
              : '…',
            to: `/job-orders/${jobOrderId}`,
          },
          { label: t('invoices.newInvoice') },
        ]
      : [
          { label: t('invoices.title'), to: '/invoices' },
          { label: t('invoices.newInvoice') },
        ]

  const handleCancel = () => {
    if (dirty) setConfirmDiscard(true)
    else navigate(backTarget)
  }

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-6" data-testid="invoice-builder">
      <PageHeader
        breadcrumbs={breadcrumbs}
        backTo={backTarget}
        title={editing ? t('invoices.editInvoice') : t('invoices.newInvoice')}
        subtitle={t('invoices.builder.hint')}
      />

      {invoice?.revises_invoice_id && (
        <Alert className="rounded-2xl" data-testid="revision-banner">
          <Info aria-hidden />
          <AlertDescription>
            {t('invoices.builder.revisionBanner', { number: invoice.display_number ?? '' })}
          </AlertDescription>
        </Alert>
      )}

      <form
        className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSave) submit()
        }}
      >
        {/* Kolom Kiri: 3 Seksi Formulir */}
        <div className="space-y-6 lg:col-span-8">
          {/* Seksi 1: Job Order & Tipe */}
          <Card className="rounded-2xl shadow-2xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">
                {t('invoices.builder.sectionJobOrder')}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {!jobOrderId && !invoice && (
                <div className="grid grid-cols-1 gap-2 sm:col-span-2">
                  <Label>{t('invoices.jobOrder')} *</Label>
                  <SearchableSelect
                    {...jobOrderLookup}
                    aria-label={t('invoices.jobOrder')}
                    aria-invalid={!!headerErrors.jobOrderId}
                    placeholder={t('invoices.builder.pickJobOrder')}
                    value={pickedJobOrder}
                    onChange={(v) => changeJobOrder(v)}
                  />
                  <FieldError message={headerErrors.jobOrderId} />
                </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor="inv-type">{t('invoices.type')}</Label>
                <Select
                  value={type}
                  onValueChange={(v) => {
                    const nextType = v as InvoiceType
                    setTypeChoice(nextType)
                    if (nextType === 'proforma') {
                      setLessProformaId(null)
                      setAdvanceDeduction('')
                    }
                  }}
                >
                  <SelectTrigger id="inv-type" aria-invalid={!!headerErrors.type}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TYPES.map((v) => (
                      <SelectItem key={v} value={v}>
                        {t(`invoices.${v}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError message={headerErrors.type} />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="inv-date">{t('invoices.invoiceDate')}</Label>
                <Input
                  id="inv-date"
                  type="date"
                  min={DATE_MIN}
                  max={DATE_MAX}
                  aria-invalid={!!headerErrors.invoiceDate}
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">{t('invoices.builder.dateHint')}</p>
                <FieldError message={headerErrors.invoiceDate} />
              </div>
            </CardContent>
          </Card>

          {/* Seksi 2: Baris Tagihan & Diskon */}
          <Card className="rounded-2xl shadow-2xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">
                {t('invoices.builder.sectionLines')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {otherErrors.map(([key, message]) => (
                <FieldError key={key} message={message} />
              ))}

              {!jobId && (
                <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                  {t('invoices.builder.pickFirst')}
                </p>
              )}
              {jobId && isLoading && (
                <div className="grid gap-2" aria-busy="true">
                  <Skeleton className="h-16 w-full rounded-xl" />
                  <Skeleton className="h-16 w-full rounded-xl" />
                </div>
              )}
              {jobId && isError && !isLoading && <QueryError onRetry={() => void refetch()} />}
              {jobId && summary && items.length === 0 && (
                <div
                  className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground"
                  data-testid="builder-no-items"
                >
                  {t('invoices.builder.noItems')}{' '}
                  <Link
                    to={`/job-orders/${jobId}`}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    {t('invoices.builder.openJobOrder')}
                  </Link>
                </div>
              )}

              {summary && items.length > 0 && (
                <div className="space-y-2">
                  <div
                    className="hidden grid-cols-[1.75rem_minmax(0,1fr)_7rem_7rem_7rem] gap-x-3 px-3 text-xs font-medium text-muted-foreground sm:grid"
                    aria-hidden
                  >
                    <span />
                    <span>{t('invoices.description')}</span>
                    <span className="text-right">{t('invoices.builder.billing')}</span>
                    <span className="text-right">{t('invoices.builder.billed')}</span>
                    <span className="text-right">{t('invoices.builder.left')}</span>
                  </div>
                  <ul className="grid gap-2.5" aria-label={t('invoices.builder.items')}>
                    {items.map((item) => {
                      const pick = picks[item.id]
                      const left = leftCents(item)
                      const awaiting = item.billing_amount == null || item.pricing_status !== 'ready'
                      const fully = !awaiting && left <= 0n
                      const reason = awaiting
                        ? t(
                            item.pricing_status === 'awaiting_cost'
                              ? 'invoices.builder.waitingCost'
                              : 'invoices.builder.waitingPrice',
                          )
                        : fully
                          ? t('invoices.builder.fullyBilled')
                          : null
                      const errors = rowErrors[`item:${item.id}`] ?? {}
                      return (
                        <li
                          key={item.id}
                          data-testid="builder-item"
                          data-item-id={item.id}
                          className={`rounded-xl border p-3.5 transition-colors ${
                            pick ? 'border-primary/60 bg-primary/5' : 'border-border bg-card'
                          } ${reason && !pick ? 'bg-muted/40' : ''}`}
                        >
                          <div className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 sm:grid-cols-[1.75rem_minmax(0,1fr)_7rem_7rem_7rem]">
                            <Checkbox
                              className="mt-0.5"
                              checked={!!pick}
                              disabled={!pick && !!reason}
                              aria-label={t('invoices.builder.bill', {
                                description: item.description,
                              })}
                              onCheckedChange={(v) => toggleItem(item, v === true)}
                            />
                            <div className="min-w-0">
                              <div className="break-words text-sm font-medium">
                                {item.description}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {item.category?.name ?? '—'}
                                {reason && !pick && (
                                  <span className="ml-2 font-medium text-amber-700 dark:text-amber-300">
                                    · {reason}
                                  </span>
                                )}
                              </div>
                            </div>
                            <dl className="col-span-2 grid grid-cols-3 gap-2 text-xs sm:contents sm:text-sm">
                              <div className="sm:text-right">
                                <dt className="text-muted-foreground sm:sr-only">
                                  {t('invoices.builder.billing')}
                                </dt>
                                <dd className="tabular-nums">{formatAmount(item.billing_amount)}</dd>
                              </div>
                              <div className="sm:text-right">
                                <dt className="text-muted-foreground sm:sr-only">
                                  {t('invoices.builder.billed')}
                                </dt>
                                <dd className="tabular-nums">{formatAmount(item.billed)}</dd>
                              </div>
                              <div className="sm:text-right">
                                <dt className="text-muted-foreground sm:sr-only">
                                  {t('invoices.builder.left')}
                                </dt>
                                <dd className="font-medium tabular-nums" data-testid="builder-left">
                                  {formatAmount(fromCents(left))}
                                </dd>
                              </div>
                            </dl>
                          </div>

                          {pick && (
                            <div className="mt-3 grid gap-2 border-t pt-3 sm:pl-10">
                              <div className="flex flex-wrap items-end gap-3">
                                <div className="grid gap-1">
                                  <Label className="text-xs">{t('invoices.builder.mode')}</Label>
                                  <Select
                                    value={pick.mode}
                                    onValueChange={(v) => changeMode(item, v as Mode)}
                                  >
                                    <SelectTrigger
                                      className="w-40"
                                      aria-label={t('invoices.builder.modeOf', {
                                        description: item.description,
                                      })}
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {MODES.map((m) => (
                                        <SelectItem key={m} value={m}>
                                          {t(`invoices.builder.modes.${m}`)}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                                {pick.mode !== 'remaining' && (
                                  <div className="grid gap-1">
                                    <Label className="text-xs" htmlFor={`val-${item.id}`}>
                                      {pick.mode === 'percent'
                                        ? t('invoices.builder.percent')
                                        : t('invoices.builder.amount')}
                                    </Label>
                                    <Input
                                      id={`val-${item.id}`}
                                      className="w-36"
                                      type="number"
                                      inputMode="decimal"
                                      step="0.01"
                                      min={0}
                                      max={pick.mode === 'percent' ? 100 : undefined}
                                      aria-invalid={!!(errors.amount || errors.percent)}
                                      value={pick.value}
                                      onChange={(e) => setPick(item.id, { value: e.target.value })}
                                    />
                                  </div>
                                )}
                                <p
                                  className="pb-2 text-sm text-muted-foreground tabular-nums"
                                  data-testid="builder-term"
                                >
                                  {t('invoices.builder.bills', {
                                    amount: formatCurrencyAmount(
                                      currency,
                                      fromCents(termCents(item, pick)),
                                    ),
                                  })}
                                </p>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="ml-auto h-8 rounded-full"
                                  aria-expanded={pick.showText}
                                  onClick={() => setPick(item.id, { showText: !pick.showText })}
                                >
                                  {t('invoices.builder.editText')}
                                </Button>
                              </div>
                              <FieldError message={errors.amount} />
                              <FieldError message={errors.percent} />
                              <FieldError message={errors.jobOrderItemId} />
                              {pick.showText && (
                                <div className="grid gap-1">
                                  <Label className="text-xs" htmlFor={`txt-${item.id}`}>
                                    {t('invoices.builder.text')}
                                  </Label>
                                  <Input
                                    id={`txt-${item.id}`}
                                    maxLength={2000}
                                    placeholder={item.description}
                                    aria-invalid={!!errors.description}
                                    value={pick.description}
                                    onChange={(e) =>
                                      setPick(item.id, { description: e.target.value })
                                    }
                                  />
                                  <FieldError message={errors.description} />
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}

              {summary && (
                <section className="grid grid-cols-1 gap-2 border-t pt-4" aria-labelledby="inv-discounts-title">
                  <div className="flex items-center justify-between gap-3">
                    <h3 id="inv-discounts-title" className="text-sm font-semibold">
                      {t('invoices.builder.discounts')}
                    </h3>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-full gap-1"
                      onClick={() => {
                        setDiscounts((all) => [
                          ...all,
                          { key: nextDiscountKey, description: '', amount: '' },
                        ])
                        setNextDiscountKey((k) => k + 1)
                      }}
                    >
                      <Plus className="size-4" />
                      {t('invoices.builder.addDiscount')}
                    </Button>
                  </div>
                  {discounts.map((d, index) => {
                    const errors = rowErrors[`discount:${d.key}`] ?? {}
                    const edit = (patch: Partial<Discount>) => {
                      setDiscounts((all) =>
                        all.map((x) => (x.key === d.key ? { ...x, ...patch } : x)),
                      )
                      clearRowErrors(`discount:${d.key}`)
                    }
                    return (
                      <div
                        key={d.key}
                        data-testid="builder-discount"
                        className="grid grid-cols-1 gap-2 rounded-xl border border-border p-3.5 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-start"
                      >
                        <div className="grid gap-1">
                          <Label className="text-xs" htmlFor={`disc-d-${d.key}`}>
                            {t('invoices.builder.discountDescription')} *
                          </Label>
                          <Input
                            id={`disc-d-${d.key}`}
                            maxLength={2000}
                            aria-invalid={!!errors.description}
                            value={d.description}
                            onChange={(e) => edit({ description: e.target.value })}
                          />
                          <FieldError message={errors.description} />
                        </div>
                        <div className="grid gap-1">
                          <Label className="text-xs" htmlFor={`disc-a-${d.key}`}>
                            {t('invoices.builder.discountAmount')} *
                          </Label>
                          <Input
                            id={`disc-a-${d.key}`}
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min={0}
                            aria-invalid={!!errors.amount}
                            value={d.amount}
                            onChange={(e) => edit({ amount: e.target.value })}
                          />
                          <FieldError message={errors.amount} />
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:bg-destructive/10 sm:mt-5"
                          aria-label={t('invoices.builder.removeDiscount', { n: index + 1 })}
                          onClick={() => {
                            setDiscounts((all) => all.filter((x) => x.key !== d.key))
                            clearRowErrors(`discount:${d.key}`)
                          }}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    )
                  })}
                </section>
              )}
            </CardContent>
          </Card>

          {/* Seksi 3: Potongan Uang Muka / Proforma & Catatan */}
          <Card className="rounded-2xl shadow-2xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">
                {t('invoices.builder.sectionAdvance')}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {!isProforma && (proformaOptions.length > 0 || lessProformaId || advanceDeduction) && (
                <>
                  <div className="grid gap-2">
                    <Label htmlFor="inv-less-proforma">{t('invoices.lessProforma')}</Label>
                    <Select
                      value={lessProformaId ?? 'none'}
                      onValueChange={(v) => {
                        if (v === 'none') {
                          setLessProformaId(null)
                          return
                        }
                        setLessProformaId(v)
                        const pickedProforma = proformaOptions.find((p) => p.id === v)
                        if (pickedProforma && !advanceDeduction.trim()) {
                          setAdvanceDeduction(pickedProforma.total)
                        }
                      }}
                    >
                      <SelectTrigger
                        id="inv-less-proforma"
                        aria-invalid={!!headerErrors.lessProformaId}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t('invoices.noProforma')}</SelectItem>
                        {proformaOptions.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.display_number ?? t('invoices.proforma')} ·{' '}
                            {formatCurrencyAmount(currency, p.total)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldError message={headerErrors.lessProformaId} />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="inv-advance">{t('invoices.advanceDeduction')}</Label>
                    <Input
                      id="inv-advance"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min={0}
                      aria-invalid={!!headerErrors.advanceDeduction}
                      value={advanceDeduction}
                      onChange={(e) => setAdvanceDeduction(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">{t('invoices.advanceHint')}</p>
                    <FieldError message={headerErrors.advanceDeduction} />
                  </div>
                </>
              )}

              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="inv-notes">{t('common.notes')}</Label>
                <Textarea
                  id="inv-notes"
                  rows={3}
                  maxLength={5000}
                  aria-invalid={!!headerErrors.notes}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <FieldError message={headerErrors.notes} />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Kolom Kanan: Kartu Ringkasan Invoice Sticky */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20">
          <Card className="rounded-2xl shadow-2xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">
                {t('invoices.builder.summaryTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5 text-xs text-muted-foreground">
                <div className="flex justify-between">
                  <span>{t('invoices.type')}</span>
                  <span className="font-medium text-foreground">{t(`invoices.${type}`)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t('invoices.builder.summaryLines', { count: pickedItems.length })}</span>
                  <span className="font-mono tabular-nums">{pickedItems.length}</span>
                </div>
                {discounts.length > 0 && (
                  <div className="flex justify-between">
                    <span>
                      {t('invoices.builder.summaryDiscounts', { count: discounts.length })}
                    </span>
                    <span className="font-mono tabular-nums">{discounts.length}</span>
                  </div>
                )}
              </div>

              {advanceCents > 0n && (summary || invoice) && (
                <div className="space-y-1.5 border-t border-border/70 pt-3 text-sm tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('invoices.subtotal')}</span>
                    <span className="font-medium">
                      {formatCurrencyAmount(currency, fromCents(previewSubtotal))}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('invoices.lessAdvance')}</span>
                    <span className="font-medium text-destructive">
                      -{formatCurrencyAmount(currency, fromCents(advanceCents))}
                    </span>
                  </div>
                </div>
              )}

              <div className="border-t border-border/70 pt-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('invoices.grandTotal')}
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums" data-testid="builder-preview">
                  {summary || invoice
                    ? formatCurrencyAmount(currency, fromCents(previewTotal))
                    : '—'}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('invoices.builder.previewHint')}
                </p>
              </div>

              {incomplete && (
                <p
                  className="rounded-xl bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300"
                  data-testid="builder-incomplete"
                >
                  {t('invoices.builder.incomplete')}
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <Button type="submit" className="w-full rounded-full" disabled={!canSave}>
                  {save.isPending ? t('common.saving') : t('common.save')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full rounded-full"
                  onClick={handleCancel}
                >
                  {t('common.cancel')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </aside>
      </form>

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.unsavedTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('common.unsavedBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t('common.keepEditing')}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => navigate(backTarget)}
            >
              {t('common.discardChanges')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
