/**
 * ============================================================================
 * @file InvoiceDetailPage.tsx
 * @description Halaman rincian satu invoice: baris item & total tagihan,
 *              informasi rekening tujuan, riwayat revisi nomor, log aktivitas,
 *              serta aksi siklus hidup (Edit, Issue, Mark Paid, Revise, PDF, Delete).
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Pengambilan Data: Memuat detail invoice via `GET /invoices/{id}` (tanpa
 *    retry untuk HTTP 404 agar langsung menampilkan `NotFoundPage`).
 * 2. Tab Rincian & Aktivitas: Menampilkan tabel baris responsif (`LinesTable`),
 *    kartu rekening pembayaran, catatan, dan riwayat revisi atau log aktivitas.
 * 3. Dialog Aksi: Membuka modal sesuai status & izin (`InvoiceBuilderDialog`,
 *    `IssueDialog`, `MarkPaidDialog`, `ReviseDialog`, `DeleteInvoiceDialog`).
 * ============================================================================
 */

import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import axios from 'axios'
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
import {
  formatAmount,
  formatCurrencyAmount,
  formatDate,
  formatDateTime,
  formatQty,
} from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { multipliesToAmount } from '@/lib/money'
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
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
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
 * Tabel responsif baris tagihan & diskon pada satu invoice.
 */
function LinesTable({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  const lines = invoice.lines ?? []

  const columns: TableColumn<InvoiceLine>[] = [
    {
      key: 'description',
      header: t('invoices.description'),
      className: 'min-w-48 max-w-96',
      render: (line) => (
        <div>
          <div className="whitespace-pre-wrap break-words font-medium">{line.description}</div>
          {line.is_discount && (
            <Badge variant="outline" className="mt-1">
              {t('invoices.discount')}
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'category',
      header: t('invoices.category'),
      render: (line) => line.category?.name ?? '—',
    },
    {
      key: 'qty',
      header: t('invoices.qty'),
      align: 'right',
      render: (line) => {
        // Aturan sama dengan PDF: tampilkan qty & harga satuan hanya jika hasil kalinya sama dengan amount.
        const multiplies = multipliesToAmount(line.qty, line.unit_price, line.amount)
        return (
          <span className="tabular-nums">{multiplies ? formatQty(line.qty) : '—'}</span>
        )
      },
    },
    {
      key: 'unitPrice',
      header: t('invoices.unitPrice'),
      align: 'right',
      render: (line) => {
        const multiplies = multipliesToAmount(line.qty, line.unit_price, line.amount)
        return (
          <span className="tabular-nums">{multiplies ? formatAmount(line.unit_price) : '—'}</span>
        )
      },
    },
    {
      key: 'amount',
      header: t('invoices.amount'),
      align: 'right',
      render: (line) => (
        <span className="font-semibold tabular-nums">{formatAmount(line.amount)}</span>
      ),
    },
  ]

  return (
    <ResponsiveTable<InvoiceLine>
      rows={lines}
      rowKey={(line) => line.id}
      columns={columns}
      testId="invoice-lines"
      rowTestId={() => 'invoice-line'}
      emptyText={t('invoices.noLines')}
    />
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman detail satu invoice: baris tagihan, total, rekening pembayaran, versi revisi, dan tombol aksi.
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
          {/* Header Nomor, Status & Aksi */}
          <header className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <h1
                  className="font-mono text-2xl font-bold tracking-tight break-all"
                  data-testid="invoice-number"
                >
                  {invoice.display_number ?? t('invoices.draftNoNumber')}
                </h1>
                <Badge variant={invoiceStatusVariant[invoice.status]} data-testid="invoice-status">
                  {t(`invoices.${invoice.status}`)}
                </Badge>
                <Badge variant="outline">{t(`invoices.${invoice.type}`)}</Badge>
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
                {invoice.status === 'sent' && canRevise && (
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
              <Fact label={t('invoices.vessel')}>{invoice.job_order?.vessel_name ?? '—'}</Fact>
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

              <div className="flex justify-end">
                <div className="rounded-2xl border border-border bg-card px-5 py-3 text-right shadow-2xs">
                  <div className="text-xs text-muted-foreground">{t('invoices.total')}</div>
                  <div
                    className="text-xl font-bold tabular-nums"
                    data-testid="invoice-total"
                  >
                    {formatCurrencyAmount(invoice.currency, invoice.total)}
                  </div>
                </div>
              </div>

              {invoice.bank_account && (
                <Card className="rounded-2xl shadow-2xs" data-testid="invoice-bank">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">{t('invoices.payTo')}</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                    <div>
                      <span className="text-muted-foreground">
                        {t('settings.billing.bankName')}:{' '}
                      </span>
                      {invoice.bank_account.bank_name}
                    </div>
                    <div>
                      <span className="text-muted-foreground">
                        {t('settings.billing.accountName')}:{' '}
                      </span>
                      {invoice.bank_account.account_name}
                    </div>
                    <div>
                      <span className="text-muted-foreground">
                        {t('settings.billing.accountNumber')}:{' '}
                      </span>
                      <span className="font-mono">{invoice.bank_account.account_number}</span>
                    </div>
                    {invoice.bank_account.swift_code && (
                      <div>
                        <span className="text-muted-foreground">
                          {t('settings.billing.swiftCode')}:{' '}
                        </span>
                        <span className="font-mono">{invoice.bank_account.swift_code}</span>
                      </div>
                    )}
                    {invoice.bank_account.branch && (
                      <div>
                        <span className="text-muted-foreground">
                          {t('settings.billing.branch')}:{' '}
                        </span>
                        {invoice.bank_account.branch}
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
          <IssueDialog invoice={invoice} open={dialog === 'issue'} onOpenChange={(o) => !o && close()} />
          <MarkPaidDialog invoice={invoice} open={dialog === 'pay'} onOpenChange={(o) => !o && close()} />
          <ReviseDialog invoice={invoice} open={dialog === 'revise'} onOpenChange={(o) => !o && close()} />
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
