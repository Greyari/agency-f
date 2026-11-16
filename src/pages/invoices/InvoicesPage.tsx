import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { downloadFile } from '@/lib/download'
import { formatCurrencyAmount, formatDate } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useCan } from '@/store/auth'
import type { Invoice, Paginated } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { Download, FileText, Plus } from 'lucide-react'
import InvoiceBuilderDialog from './InvoiceBuilderDialog'

const STATUSES = ['all', 'draft', 'sent', 'paid', 'void'] as const
const TYPES = ['pre_departure', 'additional'] as const

const jobOrderLabel = (jo?: Invoice['job_order']) => (jo ? `${jo.jo_number} · ${jo.vessel_name}` : '—')

function InvoiceNumber({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  return (
    <Link to={`/invoices/${invoice.id}`} className="font-mono text-primary underline-offset-2 hover:underline" data-testid="invoice-link">
      {invoice.display_number ?? <span className="font-sans text-muted-foreground">{t('invoices.draftShort')}</span>}
    </Link>
  )
}

/** Every invoice, newest first. Reading is open to every role; the actions live on the invoice's own page. */
export default function InvoicesPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const canCreate = useCan('invoices.manage')

  const initial = params.get('status') ?? 'all'
  const [status, setStatus] = useState<string>((STATUSES as readonly string[]).includes(initial) ? initial : 'all')
  const [type, setType] = useState('all')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)
  const [builderOpen, setBuilderOpen] = useState(false)

  const filters = {
    status: status === 'all' ? undefined : status,
    type: type === 'all' ? undefined : type,
    search: debouncedSearch.trim() || undefined,
  }

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['invoices', { ...filters, page }],
    queryFn: async () => (await api.get<Paginated<Invoice>>('/invoices', { params: { ...filters, page } })).data,
    placeholderData: keepPreviousData,
  })

  const exportAs = async (format: 'xlsx' | 'pdf') => {
    try {
      await downloadFile('/invoices/export', `invoices.${format}`, { format, ...filters })
    } catch (e) {
      // The answer is a blob, so its JSON message cannot be read; a 422 on the PDF means more rows than one file takes.
      toast.error(format === 'pdf' && axios.isAxiosError(e) && e.response?.status === 422 ? t('invoices.exportTooMany') : t('invoices.exportFailed'))
    }
  }

  const rows = data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('invoices.title')}</h1>
          {data && <p className="text-sm text-muted-foreground">{t('common.total', { count: data.total })}</p>}
        </div>
        <div className="flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline"><Download className="mr-2 size-4" /> {t('invoices.export')}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void exportAs('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportAs('pdf')}>PDF (.pdf)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canCreate && (
            <Button onClick={() => setBuilderOpen(true)}><Plus className="mr-1 size-4" /> {t('invoices.newInvoice')}</Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <TabsList>
            <TabsTrigger value="all">{t('common.all')}</TabsTrigger>
            <TabsTrigger value="draft">{t('invoices.draft')}</TabsTrigger>
            <TabsTrigger value="sent">{t('invoices.sent')}</TabsTrigger>
            <TabsTrigger value="paid">{t('invoices.paid')}</TabsTrigger>
            <TabsTrigger value="void">{t('invoices.void')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input className="max-w-xs" placeholder={t('common.search')} aria-label={t('common.search')} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        <Select value={type} onValueChange={(v) => { setType(v); setPage(1) }}>
          <SelectTrigger className="w-44" aria-label={t('invoices.type')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('invoices.allTypes')}</SelectItem>
            {TYPES.map((v) => <SelectItem key={v} value={v}>{t(`invoices.${v}`)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="hidden rounded-md border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('invoices.number')}</TableHead>
              <TableHead>{t('invoices.jobOrder')}</TableHead>
              <TableHead>{t('invoices.billedTo')}</TableHead>
              <TableHead>{t('invoices.type')}</TableHead>
              <TableHead>{t('invoices.invoiceDate')}</TableHead>
              <TableHead className="text-right">{t('invoices.total')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={7} className="py-4"><Skeleton className="h-6 w-full" /></TableCell>
                </TableRow>
              ))
            )}
            {isError && !isLoading && (
              <TableRow><TableCell colSpan={7}><QueryError onRetry={() => void refetch()} /></TableCell></TableRow>
            )}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="h-48">
                  <EmptyState icon={<FileText />} title={t('common.noData')} description={t('invoices.noInvoices')} />
                </TableCell>
              </TableRow>
            )}
            {rows.map((inv) => (
              <TableRow key={inv.id} data-testid="invoice-row" className={inv.status === 'void' ? 'text-muted-foreground' : undefined}>
                <TableCell className="whitespace-nowrap font-medium"><InvoiceNumber invoice={inv} /></TableCell>
                <TableCell className="whitespace-nowrap">
                  {inv.job_order
                    ? <Link to={`/job-orders/${inv.job_order.id}`} className="text-primary underline-offset-2 hover:underline">{jobOrderLabel(inv.job_order)}</Link>
                    : '—'}
                </TableCell>
                <TableCell>{inv.billed_to ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap">{t(`invoices.${inv.type}`)}</TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(inv.invoice_date)}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatCurrencyAmount(inv.currency, inv.total)}</TableCell>
                <TableCell><Badge variant={invoiceStatusVariant[inv.status]}>{t(`invoices.${inv.status}`)}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Mobile card layout */}
      <div className="grid grid-cols-1 gap-4 md:hidden">
        {isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-md" />)}
        {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}
        {!isLoading && !isError && rows.length === 0 && (
          <div className="h-48">
            <EmptyState icon={<FileText />} title={t('common.noData')} description={t('invoices.noInvoices')} />
          </div>
        )}
        {rows.map((inv) => (
          <div key={inv.id} className={`flex flex-col gap-2 rounded-md border bg-card p-4 shadow-sm ${inv.status === 'void' ? 'text-muted-foreground' : ''}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 break-all text-base font-medium"><InvoiceNumber invoice={inv} /></div>
              <Badge variant={invoiceStatusVariant[inv.status]}>{t(`invoices.${inv.status}`)}</Badge>
            </div>
            <div className="flex justify-between gap-2 text-sm text-muted-foreground">
              <div className="min-w-0 break-words">{jobOrderLabel(inv.job_order)}</div>
              <div className="shrink-0">{t(`invoices.${inv.type}`)}</div>
            </div>
            <div className="text-sm text-muted-foreground">{inv.billed_to ?? '—'} · {formatDate(inv.invoice_date)}</div>
            <div className="mt-1 font-semibold tabular-nums">{formatCurrencyAmount(inv.currency, inv.total)}</div>
          </div>
        ))}
      </div>

      {data && data.last_page > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">{t('common.pageOf', { page: data.current_page, last: data.last_page })}</span>
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('common.previous')}</Button>
          <Button variant="outline" size="sm" disabled={page >= data.last_page} onClick={() => setPage((p) => p + 1)}>{t('common.next')}</Button>
        </div>
      )}

      <InvoiceBuilderDialog open={builderOpen} onOpenChange={setBuilderOpen} />
    </div>
  )
}
