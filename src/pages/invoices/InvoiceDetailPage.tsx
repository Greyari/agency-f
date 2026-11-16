import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import axios from 'axios'
import { api } from '@/api/client'
import { formatCurrencyAmount, formatDate, formatDateTime, formatAmount, formatQty } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { multipliesToAmount } from '@/lib/money'
import { useCan } from '@/store/auth'
import type { AuditChange, Invoice, InvoiceActivity, InvoiceLine } from '@/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import NotFoundPage from '@/pages/errors/NotFoundPage'
import InvoiceBuilderDialog from './InvoiceBuilderDialog'
import { DeleteInvoiceDialog, DownloadPdfButton, IssueDialog, MarkPaidDialog, ReviseDialog } from './InvoiceActions'
import { ArrowLeft, CircleCheck, FilePen, History, Send, Trash2, TriangleAlert } from 'lucide-react'

const isNotFound = (error: unknown) => axios.isAxiosError(error) && error.response?.status === 404

type Dialog = 'edit' | 'issue' | 'pay' | 'revise' | 'delete' | null

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium">{children}</dd>
    </div>
  )
}

const changeValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return '—'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function ActivityFeed({ invoiceId }: { invoiceId: string }) {
  const { t } = useTranslation()
  // Under ['invoice', id] on purpose: any invoice write refreshes the page and this feed together.
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['invoice', invoiceId, 'activities'],
    queryFn: async () => (await api.get<{ data: InvoiceActivity[] }>(`/invoices/${invoiceId}/activities`)).data.data,
  })

  if (isLoading) return <Skeleton className="h-24 w-full" />
  if (isError) return <QueryError onRetry={() => void refetch()} />
  if (!data || data.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t('invoices.noActivity')}</p>

  return (
    <ul className="grid gap-3" aria-label={t('invoices.tabActivity')} data-testid="invoice-activity">
      {data.map((row) => (
        <li key={row.id} className="rounded-md border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{row.causer?.name ?? t('invoices.system')}</span>
            <span className="text-xs text-muted-foreground">{formatDateTime(row.created_at)}</span>
          </div>
          <p className="text-muted-foreground">{row.description}</p>
          {row.changes.length > 0 && (
            <ul className="mt-1 grid gap-0.5 text-xs">
              {row.changes.map((change: AuditChange) => (
                <li key={change.field} className="break-words">
                  <code className="font-mono">{change.field}</code>: {changeValue(change.old)} → {changeValue(change.new)}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}

function LinesTable({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  const lines = invoice.lines ?? []

  return (
    <div className="rounded-md border">
      <Table data-testid="invoice-lines">
        <TableHeader>
          <TableRow>
            <TableHead>{t('invoices.description')}</TableHead>
            <TableHead>{t('invoices.category')}</TableHead>
            <TableHead className="text-right">{t('invoices.qty')}</TableHead>
            <TableHead className="text-right">{t('invoices.unitPrice')}</TableHead>
            <TableHead className="text-right">{t('invoices.amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.length === 0 && (
            <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">{t('invoices.noLines')}</TableCell></TableRow>
          )}
          {lines.map((line: InvoiceLine) => {
            // Same rule as the PDF: print quantity and unit price only when they multiply to the amount.
            const multiplies = multipliesToAmount(line.qty, line.unit_price, line.amount)
            return (
              <TableRow key={line.id} data-testid="invoice-line">
                <TableCell className="min-w-48 max-w-96">
                  <div className="whitespace-pre-wrap break-words">{line.description}</div>
                  {line.is_discount && <Badge variant="outline" className="mt-1">{t('invoices.discount')}</Badge>}
                </TableCell>
                <TableCell>{line.category?.name ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{multiplies ? formatQty(line.qty) : ''}</TableCell>
                <TableCell className="text-right tabular-nums">{multiplies ? formatAmount(line.unit_price) : ''}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatAmount(line.amount)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

/** One invoice: its lines and total, who issued it and when, the versions of its number, and what may be done to it next. */
export default function InvoiceDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams<{ id: string }>()
  const canEdit = useCan('invoices.manage')
  const canIssue = useCan('invoices.issue')
  const canDelete = useCan('invoices.delete')
  const canRevise = useCan('invoices.revise')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [tab, setTab] = useState('details')

  const { data: invoice, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['invoice', id],
    queryFn: async () => (await api.get<{ data: Invoice }>(`/invoices/${id}`)).data.data,
    // A missing or malformed id answers 404 for good: do not retry it.
    retry: (count, e) => !isNotFound(e) && count < 1,
  })

  if (isError && isNotFound(error)) return <NotFoundPage />

  const revisions = invoice?.revisions ?? []
  const next = invoice ? revisions[revisions.findIndex((r) => r.id === invoice.id) + 1] : undefined
  const close = () => setDialog(null)

  return (
    <div className="space-y-6">
      <Link to="/invoices" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {t('invoices.back')}
      </Link>

      {isLoading && (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-8 w-80" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}

      {invoice && (
        <>
          <header className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-semibold break-all" data-testid="invoice-number">
                {invoice.display_number ?? t('invoices.draftNoNumber')}
              </h1>
              <Badge variant={invoiceStatusVariant[invoice.status]} data-testid="invoice-status">{t(`invoices.${invoice.status}`)}</Badge>
              <Badge variant="outline">{t(`invoices.${invoice.type}`)}</Badge>
            </div>

            <div className="flex flex-wrap gap-2" data-testid="invoice-actions">
              {invoice.status === 'draft' && canEdit && (
                <Button variant="outline" onClick={() => setDialog('edit')}><FilePen className="mr-1 size-4" /> {t('common.edit')}</Button>
              )}
              {invoice.status === 'draft' && canIssue && (
                <Button onClick={() => setDialog('issue')}><Send className="mr-1 size-4" /> {t('invoices.issue.action')}</Button>
              )}
              {invoice.status === 'sent' && canIssue && (
                <Button onClick={() => setDialog('pay')}><CircleCheck className="mr-1 size-4" /> {t('invoices.markPaid')}</Button>
              )}
              {invoice.status === 'sent' && canRevise && (
                <Button variant="outline" onClick={() => setDialog('revise')}><History className="mr-1 size-4" /> {t('invoices.revise.action')}</Button>
              )}
              <DownloadPdfButton invoice={invoice} />
              {invoice.status === 'draft' && canDelete && (
                <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setDialog('delete')}>
                  <Trash2 className="mr-1 size-4" /> {t('common.delete')}
                </Button>
              )}
            </div>

            {invoice.status === 'void' && (
              <Alert variant="destructive" data-testid="void-banner">
                <TriangleAlert aria-hidden />
                <AlertDescription>
                  <span>{t('invoices.voidBanner', { reason: invoice.void_reason ?? '—' })}</span>
                  {next && (
                    <Link to={`/invoices/${next.id}`} className="ml-2 font-medium underline underline-offset-2" data-testid="void-forward">
                      {t('invoices.voidForward', { number: next.display_number ?? '' })}
                    </Link>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-md border p-4 sm:grid-cols-3 lg:grid-cols-4">
              <Fact label={t('invoices.jobOrder')}>
                {invoice.job_order
                  ? <Link to={`/job-orders/${invoice.job_order.id}`} className="text-primary underline-offset-2 hover:underline">{invoice.job_order.jo_number}</Link>
                  : '—'}
              </Fact>
              <Fact label={t('invoices.vessel')}>{invoice.job_order?.vessel_name ?? '—'}</Fact>
              <Fact label={t('invoices.billedTo')}>{invoice.billed_to ?? '—'}</Fact>
              <Fact label={t('invoices.currency')}>{invoice.currency}</Fact>
              <Fact label={t('invoices.invoiceDate')}>{formatDate(invoice.invoice_date)}</Fact>
              <Fact label={t('invoices.dueDate')}>{formatDate(invoice.due_date)}</Fact>
              <Fact label={t('invoices.issuedAt')}>
                {invoice.issued_at ? `${formatDateTime(invoice.issued_at)}${invoice.issuer ? ` · ${invoice.issuer.name}` : ''}` : '—'}
              </Fact>
              <Fact label={t('invoices.paidOn')}>{formatDate(invoice.paid_at)}</Fact>
            </dl>
          </header>

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="details">{t('invoices.tabDetails')}</TabsTrigger>
              <TabsTrigger value="activity">{t('invoices.tabActivity')}</TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="mt-4 space-y-4">
              <LinesTable invoice={invoice} />

              <div className="flex justify-end">
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">{t('invoices.total')}</div>
                  <div className="text-xl font-semibold tabular-nums" data-testid="invoice-total">{formatCurrencyAmount(invoice.currency, invoice.total)}</div>
                </div>
              </div>

              {invoice.bank_account && (
                <Card data-testid="invoice-bank">
                  <CardHeader className="pb-2"><CardTitle className="text-sm">{t('invoices.payTo')}</CardTitle></CardHeader>
                  <CardContent className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                    <div><span className="text-muted-foreground">{t('settings.billing.bankName')}: </span>{invoice.bank_account.bank_name}</div>
                    <div><span className="text-muted-foreground">{t('settings.billing.accountName')}: </span>{invoice.bank_account.account_name}</div>
                    <div><span className="text-muted-foreground">{t('settings.billing.accountNumber')}: </span><span className="font-mono">{invoice.bank_account.account_number}</span></div>
                    {invoice.bank_account.swift_code && <div><span className="text-muted-foreground">{t('settings.billing.swiftCode')}: </span>{invoice.bank_account.swift_code}</div>}
                    {invoice.bank_account.branch && <div><span className="text-muted-foreground">{t('settings.billing.branch')}: </span>{invoice.bank_account.branch}</div>}
                  </CardContent>
                </Card>
              )}

              {invoice.notes && (
                <div className="rounded-md border p-3 text-sm">
                  <div className="mb-1 text-xs text-muted-foreground">{t('common.notes')}</div>
                  <p className="whitespace-pre-wrap break-words">{invoice.notes}</p>
                </div>
              )}

              {revisions.length > 1 && (
                <Card data-testid="revision-history">
                  <CardHeader className="pb-2"><CardTitle className="text-sm">{t('invoices.revisionHistory')}</CardTitle></CardHeader>
                  <CardContent>
                    <ul className="divide-y text-sm">
                      {revisions.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-testid="revision-row">
                          {r.id === invoice.id
                            ? <span className="font-mono font-medium">{r.display_number}</span>
                            : <Link to={`/invoices/${r.id}`} className="font-mono text-primary underline-offset-2 hover:underline">{r.display_number}</Link>}
                          <Badge variant={invoiceStatusVariant[r.status]}>{t(`invoices.${r.status}`)}</Badge>
                          {r.id === invoice.id && <span className="text-xs text-muted-foreground">{t('invoices.thisVersion')}</span>}
                          {r.void_reason && <span className="min-w-0 break-words text-muted-foreground">{r.void_reason}</span>}
                          <span className="ml-auto text-xs text-muted-foreground">{formatDate(r.issued_at)}</span>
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

          <InvoiceBuilderDialog open={dialog === 'edit'} onOpenChange={(o) => !o && close()} invoice={invoice} />
          <IssueDialog invoice={invoice} open={dialog === 'issue'} onOpenChange={(o) => !o && close()} />
          <MarkPaidDialog invoice={invoice} open={dialog === 'pay'} onOpenChange={(o) => !o && close()} />
          <ReviseDialog invoice={invoice} open={dialog === 'revise'} onOpenChange={(o) => !o && close()} />
          <DeleteInvoiceDialog invoice={invoice} open={dialog === 'delete'} onOpenChange={(o) => !o && close()} />
        </>
      )}
    </div>
  )
}
