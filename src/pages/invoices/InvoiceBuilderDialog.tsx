/**
 * ============================================================================
 * @file InvoiceBuilderDialog.tsx
 * @description Modal pembangun & penyunting draft invoice dari Job Sheet:
 *              memilih item tagihan (Remaining, Amount, atau Percent),
 *              menambahkan baris diskon, melihat pratinjau total (integer cents),
 *              serta memetakan galat validasi baris API ke tiap item terkait.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Inisialisasi & Muat Billing Summary: Mengambil ringkasan item & sisa
 *    tagihan via `GET /job-orders/{id}/billing-summary` (`staleTime: 0`).
 * 2. Pemilihan Item & Diskon: Pengguna mencentang item, memilih mode tagih
 *    (`remaining` / `amount` / `percent`), mengubah teks opsional, atau
 *    menambah baris diskon bernilai positif (dikirim negatif).
 * 3. Pratinjau & Simpan: Menghitung pratinjau total secara akurat dengan
 *    integer cents (`BigInt`), lalu menyimpan via `POST /invoices` atau
 *    `PUT /invoices/{id}` sambil memetakan galat `lines.N.*` ke baris asal.
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Info, Plus, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatAmount, formatCurrencyAmount } from '@/lib/format'
import { invalidateInvoices } from '@/lib/invoices'
import { invoicableJobOrderLookup } from '@/lib/lookups'
import { fromCents, percentOfCents, toCents } from '@/lib/money'
import { useDirty } from '@/hooks/use-dirty'
import type { BillingSummary, Invoice, InvoiceType } from '@/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES, CONSTANTS & HELPERS)
// ============================================================================

// Didefinisikan di level modul agar referensi lookup stabil antar-render.
const jobOrderLookup = invoicableJobOrderLookup()

const TYPES: InvoiceType[] = ['pre_departure', 'additional', 'proforma']
const DATE_MIN = '1900-01-01'
const DATE_MAX = '2999-12-31'

type Mode = 'remaining' | 'amount' | 'percent'
const MODES: Mode[] = ['remaining', 'amount', 'percent']

/**
 * State pilihan satu item job sheet: mode penagihan, nominal/persentase, dan teks deskripsi.
 * `original` menyimpan teks awal saat edit agar hanya teks yang diubah yang dikirim ke API.
 */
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

/**
 * Payload baris invoice sesuai urutan kirim serta indeks asalnya untuk pemetaan error `lines.N.*`.
 */
interface Built {
  lines: Record<string, unknown>[]
  sent: Sent[]
}

/** Error validasi per baris (`lines.N.amount`, `.percent`, `.jobOrderItemId`, `.description`). */
type RowErrors = Record<string, string>

const rowKey = (sent: Sent) => (sent.kind === 'item' ? `item:${sent.id}` : `discount:${sent.key}`)

/**
 * Membentuk state pilihan awal dari baris invoice yang sedang disunting.
 */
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

/**
 * Mengambil baris diskon awal (baris tanpa `job_order_item_id`) dengan tanda minus dilepas untuk input positif.
 */
function initialDiscounts(invoice?: Invoice): Discount[] {
  return (invoice?.lines ?? [])
    .filter((line) => line.job_order_item_id === null)
    .map((line, key) => ({
      key,
      description: line.description,
      amount: line.amount.replace(/^-/, ''),
    }))
}

/**
 * Mengubah nominal diskon positif dari input menjadi string negatif sesuai kontrak API.
 */
const discountAmount = (value: string) => `-${value.trim().replace(/^[-+]/, '')}`

// ============================================================================
// 2. KOMPONEN UTAMA & FORM BUILDER (MAIN COMPONENT)
// ============================================================================

/**
 * Pembangun draft invoice baru dari job order atau editor draft yang sudah ada.
 * Hanya me-mount form saat `open` bernilai true agar setiap pembukaan dimulai bersih.
 */
export default function InvoiceBuilderDialog({
  open,
  onOpenChange,
  jobOrderId,
  invoice,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  jobOrderId?: string
  invoice?: Invoice
}) {
  if (!open) return null
  return <BuilderForm onOpenChange={onOpenChange} jobOrderId={jobOrderId} invoice={invoice} />
}

/**
 * Form interaktif pemilihan item job sheet, diskon, dan pratinjau total invoice.
 */
function BuilderForm({
  onOpenChange,
  jobOrderId,
  invoice,
}: {
  onOpenChange: (open: boolean) => void
  jobOrderId?: string
  invoice?: Invoice
}) {
  // --- A. State & Query Ringkasan Billing ---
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

  const jobId = invoice?.job_order_id ?? jobOrderId ?? pickedJobOrder

  // [Tahap 1] Muat ringkasan billing terbaru agar sisa nominal item selalu akurat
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
  // Default untuk invoice baru: bila sudah ada invoice final (bukan proforma/draft/void) pada JO ini, pilih 'additional'.
  const hasIssued = (summary?.invoices ?? []).some(
    (i) => i.type !== 'proforma' && i.status !== 'draft' && i.status !== 'void',
  )
  const type: InvoiceType = typeChoice ?? (hasIssued ? 'additional' : 'pre_departure')
  const isProforma = type === 'proforma'
  const proformaOptions = (summary?.invoices ?? []).filter(
    (i) => i.type === 'proforma' && i.status !== 'void' && i.id !== invoice?.id,
  )

  // Tambahkan kembali nominal yang sudah ditagihkan oleh draft ini sendiri saat menghitung ruang tersisa.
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

  // Nilai amount/percent kosong tidak boleh dikirim sebagai "sisa" tanpa disengaja.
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
    // Saat berpindah ke mode nominal, awali dari nilai tagih aktif agar pengguna cukup menyesuaikan angka.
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

  // [Tahap 2] Susun payload baris beserta peta indeksnya untuk pelaporan error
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

  // [Tahap 3] Simpan draft ke API dan petakan error validasi ke header atau baris terkait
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
      onOpenChange(false)
      if (!invoice) navigate(`/invoices/${saved.id}`)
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
      // Jika error ada pada deskripsi item, buka panel "Edit text" agar FieldError terlihat.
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

  // Wajib menunggu job sheet termuat karena API mengganti seluruh baris invoice sesuai payload yang dikirim.
  const canSave = !!jobId && !!summary && !save.isPending && !incomplete
  const otherErrors = Object.entries(headerErrors).filter(
    ([key]) =>
      !['jobOrderId', 'type', 'invoiceDate', 'lessProformaId', 'advanceDeduction', 'notes'].includes(
        key,
      ),
  )

  // --- C. Render Antarmuka (JSX) ---
  return (
    <Dialog open onOpenChange={onOpenChange} dirty={dirty}>
      <DialogContent
        className="max-h-[92svh] overflow-y-auto sm:max-w-4xl"
        data-testid="invoice-builder"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t('invoices.editInvoice') : t('invoices.newInvoice')}
          </DialogTitle>
          <DialogDescription>{t('invoices.builder.hint')}</DialogDescription>
        </DialogHeader>

        <form
          className="grid grid-cols-1 gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSave) submit()
          }}
        >
          {invoice?.revises_invoice_id && (
            <Alert className="rounded-xl" data-testid="revision-banner">
              <Info aria-hidden />
              <AlertDescription>
                {t('invoices.builder.revisionBanner', { number: invoice.display_number ?? '' })}
              </AlertDescription>
            </Alert>
          )}

          {/* Informasi Header Invoice */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {!jobOrderId && !invoice && (
              // grid-cols-1 menjaga label job order yang panjang tetap terpotong di dalam dialog.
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
                rows={2}
                maxLength={5000}
                aria-invalid={!!headerErrors.notes}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <FieldError message={headerErrors.notes} />
            </div>
          </div>

          {/* Daftar Item Job Sheet yang Akan Ditagih */}
          <section className="grid grid-cols-1 gap-2" aria-labelledby="inv-items-title">
            <h3 id="inv-items-title" className="text-sm font-semibold">
              {t('invoices.builder.items')}
            </h3>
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
                  className="font-medium text-gold-text underline-offset-2 hover:underline"
                  onClick={() => onOpenChange(false)}
                >
                  {t('invoices.builder.openJobOrder')}
                </Link>
              </div>
            )}

            {summary && items.length > 0 && (
              <>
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
                                  onChange={(e) => setPick(item.id, { description: e.target.value })}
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
              </>
            )}
          </section>

          {/* Baris Diskon */}
          {summary && (
            <section className="grid grid-cols-1 gap-2" aria-labelledby="inv-discounts-title">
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

          {/* Footer Pratinjau Total & Simpan */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div>
              {advanceCents > 0n && (summary || invoice) && (
                <div className="mb-1 flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
                  <span>
                    {t('invoices.subtotal')}:{' '}
                    {formatCurrencyAmount(currency, fromCents(previewSubtotal))}
                  </span>
                  <span>
                    {t('invoices.lessAdvance')}: -
                    {formatCurrencyAmount(currency, fromCents(advanceCents))}
                  </span>
                </div>
              )}
              <div className="text-xs text-muted-foreground">{t('invoices.builder.preview')}</div>
              <div className="text-lg font-bold tabular-nums" data-testid="builder-preview">
                {summary || invoice ? formatCurrencyAmount(currency, fromCents(previewTotal)) : '—'}
              </div>
              <p className="max-w-md text-xs text-muted-foreground">
                {t('invoices.builder.previewHint')}
              </p>
            </div>
            <DialogFooter className="items-center">
              {incomplete && (
                <p
                  className="text-xs text-muted-foreground sm:mr-2"
                  data-testid="builder-incomplete"
                >
                  {t('invoices.builder.incomplete')}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => onOpenChange(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" className="rounded-full" disabled={!canSave}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
