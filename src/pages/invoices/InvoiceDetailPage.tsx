/**
 * ============================================================================
 * @file InvoiceDetailPage.tsx
 * @description Halaman rincian satu invoice mengikuti format resmi PT. AST:
 *              dukungan `PROFORMA INVOICE` vs `INVOICE`, tabel 4 kolom hierarkis
 *              (`No. | Date | Description | Amount (CCY)` dengan `formula_text`,
 *              `handling_fee`, `discount_pct`, `crew_name`), `Subtotal` /
 *              `Less: Advance / Proforma` / `GRAND TOTAL`, blok rekening tujuan
 *              (`Beneficiary / Bank / Location / Account No. / Currency / Bank Swift Code`),
 *              riwayat revisi nomor, log aktivitas, serta aksi siklus hidup invoice.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Pengambilan Data: Memuat detail invoice via `GET /invoices/{id}` (tanpa
 *    retry untuk HTTP 404 agar langsung menampilkan `NotFoundPage`).
 * 2. Tab Rincian & Aktivitas: Menampilkan tabel baris responsif (`LinesTable`
 *    4 kolom pada desktop, kartu bertumpuk bersih pada mobile), subtotal/advance/
 *    grand total, kartu rekening AST, catatan, dan riwayat revisi / aktivitas.
 * 3. Dialog Aksi: Membuka modal sesuai status & izin (`InvoiceBuilderDialog`,
 *    `IssueDialog`, `MarkPaidDialog`, `ReviseDialog`, `DeleteInvoiceDialog`).
 * ============================================================================
 */

import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import axios from 'axios'
import { format, isValid, parseISO } from 'date-fns'
import {
  ArrowLeft,
  CircleCheck,
  FilePen,
  History,
  Send,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { api } from '@/api/client'
import { formatAmount, formatCurrencyAmount, formatDate, formatDateTime } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { useIsMobile } from '@/hooks/use-mobile'
import { useCan } from '@/store/auth'
import type { AuditChange, Invoice, InvoiceActivity, InvoiceLine } from '@/types'
import ResponsiveTable, { type TableColumn } from '@/components/ResponsiveTable'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import NotFoundPage from '@/pages/errors/NotFoundPage'
import {
  DeleteInvoiceDialog,
  DownloadPdfButton,
  IssueDialog,
  MarkPaidDialog,
  ReviseDialog,
} from './InvoiceActions'
import InvoiceBuilderDialog from './InvoiceBuilderDialog'

// ============================================================================
// 1. DEFINISI TIPE DATA & HELPER (TYPES & HELPERS)
// ============================================================================

type DialogKind = 'edit' | 'issue' | 'pay' | 'revise' | 'delete' | null

/**
 * Memeriksa apakah galat API berstatus 404 Not Found.
 */
const isNotFound = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.status === 404

/**
 * Memformat nilai perubahan audit menjadi teks ringkas yang aman ditampilkan.
 */
const changeValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return '—'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/**
 * Memformat tanggal layanan baris invoice ke format AST (`dd.MM.yyyy`, mis. `06.04.2026`).
 */
function formatDotDate(value?: string | null): string {
  if (!value) return '—'
  const parsed = parseISO(value)
  return isValid(parsed) ? format(parsed, 'dd.MM.yyyy') : '—'
}

/**
 * Menentukan apakah baris merupakan baris anak hierarkis (`sub_item`, `handling_fee`, `note`, atau punya induk).
 */
function isChildLine(line: InvoiceLine): boolean {
  return (
    !!line.parent_line_id ||
    line.line_kind === 'sub_item' ||
    line.line_kind === 'handling_fee' ||
    line.line_kind === 'note'
  )
}

// ============================================================================
// 2. KOMPONEN PENDUKUNG (SUB-COMPONENTS)
// ============================================================================

/**
 * Pasangan label-nilai ringkas untuk grid metadata header invoice.
 */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium">{children}</dd>
    </div>
  )
}

/**
 * Daftar kronologis aktivitas dan perubahan field pada satu invoice.
 */
function ActivityFeed({ invoiceId }: { invoiceId: string }) {
  const { t } = useTranslation()
  // Sengaja di bawah key ['invoice', id] agar setiap tulis invoice menyegarkan detail & feed bersamaan.
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['invoice', invoiceId, 'activities'],
    queryFn: async () =>
      (await api.get<{ data: InvoiceActivity[] }>(`/invoices/${invoiceId}/activities`)).data.data,
  })

  if (isLoading) return <Skeleton className="h-24 w-full rounded-2xl" />
  if (isError) return <QueryError onRetry={() => void refetch()} />
  if (!data || data.length === 0) {
    return (
      <p className="rounded-2xl border border-border bg-card py-8 text-center text-sm text-muted-foreground">
        {t('invoices.noActivity')}
      </p>
    )
  }

  return (
    <ul className="grid gap-3" aria-label={t('invoices.tabActivity')} data-testid="invoice-activity">
      {data.map((row) => (
        <li
          key={row.id}
          className="rounded-2xl border border-border bg-card p-4 text-sm shadow-2xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{row.causer?.name ?? t('invoices.system')}</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {formatDateTime(row.created_at)}
            </span>
          </div>
          <p className="mt-0.5 text-muted-foreground">{row.description}</p>
          {row.changes.length > 0 && (
            <ul className="mt-2 grid gap-1 rounded-xl bg-muted/40 p-2.5 text-xs">
              {row.changes.map((change: AuditChange) => (
                <li key={change.field} className="break-words">
                  <code className="font-mono font-medium">{change.field}</code>:{' '}
                  {changeValue(change.old)} → {changeValue(change.new)}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * Tabel responsif baris invoice berformat AST (`No. | Date | Description | Amount (CCY)`).
 * Mendukung baris hierarkis (`group_header`, `sub_item`, `handling_fee`, `note`),
 * metadata `crew_name`, `discount_pct`, dan `formula_text`.
 */
function LinesTable({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  const isMobile = useIsMobile()
  const lines = useMemo(() => invoice.lines ?? [], [invoice.lines])

  // Penomoran berurutan hanya untuk baris level induk (child line memakai indentasi).
  const rowNumber = useMemo(() => {
    const map = new Map<string, number>()
    let num = 0
    for (const l of lines) {
      if (!isChildLine(l)) {
        num += 1
        map.set(l.id, num)
      }
    }
    return map
  }, [lines])

  const renderDescription = (line: InvoiceLine, showIndexPrefix = false) => {
    const child = isChildLine(line)
    const num = rowNumber.get(line.id)
    const isHeader = line.line_kind === 'group_header'
    const isHandling = line.line_kind === 'handling_fee'
    const showFormula =
      !!line.formula_text && line.formula_text.trim() !== line.description.trim()

    return (
      <div className={`space-y-1 ${child && !showIndexPrefix ? 'pl-5 border-l-2 border-border' : ''}`}>
        <div
          className={`whitespace-pre-wrap break-words ${
            isHeader
              ? 'font-semibold text-foreground'
              : child
                ? 'font-normal text-foreground/90'
                : 'font-medium'
          }`}
        >
          {showIndexPrefix && num !== undefined && (
            <span className="mr-1.5 font-mono text-xs font-semibold text-gold-text tabular-nums">
              #{num}
            </span>
          )}
          {line.description}
        </div>
        {showFormula && (
          <div className="whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">
            {line.formula_text}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {line.category?.name && (
            <span className="text-xs font-normal text-muted-foreground">{line.category.name}</span>
          )}
          {line.crew_name && (
            <Badge variant="outline" className="text-[11px]">
              {t('invoices.crewTag', { name: line.crew_name })}
            </Badge>
          )}
          {line.discount_pct && Number(line.discount_pct) > 0 && (
            <Badge variant="outline" className="text-[11px]">
              {t('invoices.discountPctTag', { pct: line.discount_pct })}
            </Badge>
          )}
          {isHandling && (
            <Badge
              variant="outline"
              className="border-gold-400 bg-gold-100/70 text-[11px] text-gold-text dark:border-gold-700 dark:bg-gold-900/20"
            >
              {t('invoices.handlingFeeLine')}
            </Badge>
          )}
          {line.is_discount && (
            <Badge variant="outline" className="text-[11px]">
              {t('invoices.discount')}
            </Badge>
          )}
        </div>
      </div>
    )
  }

  const renderDate = (line: InvoiceLine) => (
    <span className="font-mono text-xs text-muted-foreground tabular-nums">
      {line.is_discount || line.line_kind === 'group_header'
        ? '—'
        : formatDotDate(line.service_date)}
    </span>
  )

  const renderAmount = (line: InvoiceLine) => {
    if (line.line_kind === 'group_header' && Number(line.amount) === 0) {
      return <span className="text-muted-foreground">—</span>
    }
    return <span className="font-semibold tabular-nums">{formatAmount(line.amount)}</span>
  }

  const desktopColumns: TableColumn<InvoiceLine>[] = [
    {
      key: 'no',
      header: t('invoices.lineNo'),
      className: 'w-14 whitespace-nowrap',
      render: (line) => {
        const num = rowNumber.get(line.id)
        return (
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {num ?? '↳'}
          </span>
        )
      },
    },
    {
      key: 'date',
      header: t('invoices.lineDate'),
      className: 'w-28 whitespace-nowrap',
      render: renderDate,
    },
    {
      key: 'description',
      header: t('invoices.description'),
      className: 'min-w-56',
      render: (line) => renderDescription(line, false),
    },
    {
      key: 'amount',
      header: `${t('invoices.amount')} (${invoice.currency})`,
      align: 'right',
      className: 'whitespace-nowrap',
      render: renderAmount,
    },
  ]

  const mobileColumns: TableColumn<InvoiceLine>[] = [
    {
      key: 'description',
      header: t('invoices.description'),
      render: (line) => renderDescription(line, true),
    },
    {
      key: 'date',
      header: t('invoices.lineDate'),
      render: renderDate,
    },
    {
      key: 'amount',
      header: `${t('invoices.amount')} (${invoice.currency})`,
      align: 'right',
      render: renderAmount,
    },
  ]

  return (
    <ResponsiveTable<InvoiceLine>
      rows={lines}
      rowKey={(line) => line.id}
      columns={isMobile ? mobileColumns : desktopColumns}
      testId="invoice-lines"
      rowTestId={() => 'invoice-line'}
      rowClassName={(line) => (isChildLine(line) ? 'bg-muted/20' : undefined)}
      emptyText={t('invoices.noLines')}
    />
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman detail satu invoice: header Proforma/Final, baris hierarkis, subtotal/advance/GRAND TOTAL, rekening AST, revisi, dan tombol aksi.
 */
export default function InvoiceDetailPage() {
  // --- A. State, Hak Akses & Pengambilan Data ---
  const { t } = useTranslation()
  const { id = '' } = useParams<{ id: string }>()
  const canEdit = useCan('invoices.manage')
  const canIssue = useCan('invoices.issue')
  const canDelete = useCan('invoices.delete')
  const canRevise = useCan('invoices.revise')
  const [dialog, setDialog] = useState<DialogKind>(null)
  const [tab, setTab] = useState('details')

  // [Tahap 1] Ambil detail invoice; jangan ulangi jika API mengembalikan 404
  const { data: invoice, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['invoice', id],
    queryFn: async () => (await api.get<{ data: Invoice }>(`/invoices/${id}`)).data.data,
    retry: (count, e) => !isNotFound(e) && count < 1,
  })

  if (isError && isNotFound(error)) return <NotFoundPage />

  const revisions = invoice?.revisions ?? []
  const next = invoice ? revisions[revisions.findIndex((r) => r.id === invoice.id) + 1] : undefined
  const close = () => setDialog(null)
  const hasAdvance =
    !!invoice?.advance_deduction && Number(invoice.advance_deduction) > 0

  // --- B. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-6">
      <Link
        to="/invoices"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('invoices.back')}
      </Link>

      {isLoading && (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-8 w-80 rounded-xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
      )}
      {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}

      {invoice && (
        <>
          {/* Header Nomor, Judul Proforma/Final, Status & Aksi */}
          <header className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-bold tracking-widest uppercase text-gold-text">
                  {invoice.type === 'proforma'
                    ? t('invoices.proformaTitle')
                    : t('invoices.finalTitle')}
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1
                    className="font-mono text-2xl font-bold tracking-tight break-all"
                    data-testid="invoice-number"
                  >
                    {invoice.display_number ??
                      (invoice.type === 'proforma' && invoice.status !== 'draft'
                        ? t('invoices.proformaNumberNote')
                        : t('invoices.draftNoNumber'))}
                  </h1>
                  <Badge variant={invoiceStatusVariant[invoice.status]} data-testid="invoice-status">
                    {t(`invoices.${invoice.status}`)}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={
                      invoice.type === 'proforma'
                        ? 'border-gold-400 bg-gold-100/70 text-gold-text dark:border-gold-700 dark:bg-gold-900/20'
                        : undefined
                    }
                  >
                    {t(`invoices.${invoice.type}`)}
                  </Badge>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2" data-testid="invoice-actions">
                {invoice.status === 'draft' && canEdit && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-full px-4 gap-1.5"
                    onClick={() => setDialog('edit')}
                  >
                    <FilePen className="size-4" />
                    {t('common.edit')}
                  </Button>
                )}
                {invoice.status === 'draft' && canIssue && (
                  <Button
                    size="sm"
                    className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
                    onClick={() => setDialog('issue')}
                  >
                    <Send className="size-4" />
                    {t('invoices.issue.action')}
                  </Button>
                )}
                {invoice.status === 'sent' && canIssue && (
                  <Button
                    size="sm"
                    className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
                    onClick={() => setDialog('pay')}
                  >
                    <CircleCheck className="size-4" />
                    {t('invoices.markPaid')}
                  </Button>
                )}
                {invoice.status === 'sent' && canRevise && invoice.type !== 'proforma' && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-full px-4 gap-1.5"
                    onClick={() => setDialog('revise')}
                  >
                    <History className="size-4" />
                    {t('invoices.revise.action')}
                  </Button>
                )}
                <DownloadPdfButton invoice={invoice} />
                {invoice.status === 'draft' && canDelete && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-full px-4 gap-1.5 text-destructive hover:text-destructive"
                    onClick={() => setDialog('delete')}
                  >
                    <Trash2 className="size-4" />
                    {t('common.delete')}
                  </Button>
                )}
              </div>
            </div>

            {/* Banner Void & Tautan ke Revisi Penerus */}
            {invoice.status === 'void' && (
              <Alert variant="destructive" className="rounded-2xl" data-testid="void-banner">
                <TriangleAlert aria-hidden />
                <AlertDescription>
                  <span>{t('invoices.voidBanner', { reason: invoice.void_reason ?? '—' })}</span>
                  {next && (
                    <Link
                      to={`/invoices/${next.id}`}
                      className="ml-2 font-medium underline underline-offset-2"
                      data-testid="void-forward"
                    >
                      {t('invoices.voidForward', { number: next.display_number ?? '' })}
                    </Link>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {/* Kartu Ringkasan Metadata Invoice */}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs sm:grid-cols-3 lg:grid-cols-4">
              <Fact label={t('invoices.jobOrder')}>
                {invoice.job_order ? (
                  <Link
                    to={`/job-orders/${invoice.job_order.id}`}
                    className="text-gold-text underline-offset-2 hover:underline"
                  >
                    {invoice.job_order.jo_number}
                  </Link>
                ) : (
                  '—'
                )}
              </Fact>
              <Fact label={t('invoices.subject')}>
                {invoice.job_order?.subject || invoice.job_order?.vessel_name || '—'}
              </Fact>
              <Fact label={t('invoices.billedTo')}>{invoice.billed_to ?? '—'}</Fact>
              <Fact label={t('invoices.currency')}>{invoice.currency}</Fact>
              <Fact label={t('invoices.invoiceDate')}>
                <span className="tabular-nums">{formatDate(invoice.invoice_date)}</span>
              </Fact>
              <Fact label={t('invoices.dueDate')}>
                <span className="tabular-nums">{formatDate(invoice.due_date)}</span>
              </Fact>
              <Fact label={t('invoices.issuedAt')}>
                {invoice.issued_at
                  ? `${formatDateTime(invoice.issued_at)}${invoice.issuer ? ` · ${invoice.issuer.name}` : ''}`
                  : '—'}
              </Fact>
              <Fact label={t('invoices.paidOn')}>
                <span className="tabular-nums">{formatDate(invoice.paid_at)}</span>
              </Fact>
            </dl>
          </header>

          {/* Tab Rincian & Log Aktivitas */}
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="rounded-full">
              <TabsTrigger value="details" className="rounded-full">
                {t('invoices.tabDetails')}
              </TabsTrigger>
              <TabsTrigger value="activity" className="rounded-full">
                {t('invoices.tabActivity')}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="mt-4 space-y-4">
              <LinesTable invoice={invoice} />

              {/* Subtotal, Less Advance & GRAND TOTAL */}
              <div className="flex justify-end">
                <div className="min-w-64 space-y-2 rounded-2xl border border-border bg-card px-5 py-4 text-right shadow-2xs">
                  {hasAdvance && (
                    <div className="space-y-1.5 border-b border-border/70 pb-2 text-sm">
                      <div className="flex items-center justify-between gap-6">
                        <span className="text-muted-foreground">{t('invoices.subtotal')}</span>
                        <span className="font-medium tabular-nums">
                          {formatCurrencyAmount(
                            invoice.currency,
                            invoice.subtotal ?? invoice.total,
                          )}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-6">
                        <span className="text-muted-foreground">
                          {t('invoices.lessAdvance')}
                          {invoice.less_proforma && (
                            <>
                              {' '}
                              (
                              <Link
                                to={`/invoices/${invoice.less_proforma.id}`}
                                className="text-gold-text underline-offset-2 hover:underline"
                              >
                                {invoice.less_proforma.display_number ?? t('invoices.proforma')}
                              </Link>
                              )
                            </>
                          )}
                        </span>
                        <span className="font-medium text-destructive tabular-nums">
                          -{formatCurrencyAmount(invoice.currency, invoice.advance_deduction)}
                        </span>
                      </div>
                    </div>
                  )}
                  <div>
                    <div className="text-xs font-semibold tracking-wider uppercase text-muted-foreground">
                      {t('invoices.grandTotal')}
                    </div>
                    <div className="text-xl font-bold tabular-nums" data-testid="invoice-total">
                      {formatCurrencyAmount(invoice.currency, invoice.total)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Blok Rekening Pembayaran AST */}
              {invoice.bank_account && (
                <Card className="rounded-2xl shadow-2xs" data-testid="invoice-bank">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">{t('invoices.payTo')}</CardTitle>
                    <p className="text-xs text-muted-foreground">{t('invoices.remitNote')}</p>
                  </CardHeader>
                  <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                    <div>
                      <span className="text-muted-foreground">{t('invoices.beneficiary')}: </span>
                      <span className="font-medium">{invoice.bank_account.account_name}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t('invoices.bank')}: </span>
                      <span>{invoice.bank_account.bank_name}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t('invoices.location')}: </span>
                      <span>
                        {invoice.bank_account.location ?? invoice.bank_account.branch ?? '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t('invoices.accountNo')}: </span>
                      <span className="font-mono font-medium">
                        {invoice.bank_account.account_number}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t('invoices.currency')}: </span>
                      <span className="font-mono">{invoice.bank_account.currency}</span>
                    </div>
                    {invoice.bank_account.swift_code && (
                      <div>
                        <span className="text-muted-foreground">
                          {t('invoices.bankSwiftCode')}:{' '}
                        </span>
                        <span className="font-mono">{invoice.bank_account.swift_code}</span>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {invoice.notes && (
                <div className="rounded-2xl border border-border bg-card p-4 text-sm shadow-2xs">
                  <div className="mb-1 text-xs font-medium text-muted-foreground">
                    {t('common.notes')}
                  </div>
                  <p className="whitespace-pre-wrap break-words">{invoice.notes}</p>
                </div>
              )}

              {revisions.length > 1 && (
                <Card className="rounded-2xl shadow-2xs" data-testid="revision-history">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">
                      {t('invoices.revisionHistory')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="divide-y text-sm">
                      {revisions.map((r) => (
                        <li
                          key={r.id}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
                          data-testid="revision-row"
                        >
                          {r.id === invoice.id ? (
                            <span className="font-mono font-semibold">{r.display_number}</span>
                          ) : (
                            <Link
                              to={`/invoices/${r.id}`}
                              className="font-mono font-medium text-gold-text underline-offset-2 hover:underline"
                            >
                              {r.display_number}
                            </Link>
                          )}
                          <Badge variant={invoiceStatusVariant[r.status]}>
                            {t(`invoices.${r.status}`)}
                          </Badge>
                          {r.id === invoice.id && (
                            <span className="text-xs text-muted-foreground">
                              {t('invoices.thisVersion')}
                            </span>
                          )}
                          {r.void_reason && (
                            <span className="min-w-0 break-words text-muted-foreground">
                              {r.void_reason}
                            </span>
                          )}
                          <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">
                            {formatDate(r.issued_at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="activity" className="mt-4">
              <ActivityFeed invoiceId={invoice.id} />
            </TabsContent>
          </Tabs>

          {/* Dialog Aksi Siklus Hidup Invoice */}
          <InvoiceBuilderDialog
            open={dialog === 'edit'}
            onOpenChange={(o) => !o && close()}
            invoice={invoice}
          />
          <IssueDialog
            invoice={invoice}
            open={dialog === 'issue'}
            onOpenChange={(o) => !o && close()}
          />
          <MarkPaidDialog
            invoice={invoice}
            open={dialog === 'pay'}
            onOpenChange={(o) => !o && close()}
          />
          <ReviseDialog
            invoice={invoice}
            open={dialog === 'revise'}
            onOpenChange={(o) => !o && close()}
          />
          <DeleteInvoiceDialog
            invoice={invoice}
            open={dialog === 'delete'}
            onOpenChange={(o) => !o && close()}
          />
        </>
      )}
    </div>
  )
}
