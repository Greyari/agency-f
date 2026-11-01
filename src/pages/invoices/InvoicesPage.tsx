import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatDate, formatMoney } from '@/lib/format'
import { categoryToOption, clientLookup, invoicableJobOrderLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { Invoice, InvoiceLine, Paginated, InvoiceLineCategory, InvoiceLineAttachment } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { QueryError } from '@/components/ui/query-error'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import {
  MoreHorizontal, Plus, Trash2, Send, CheckCircle2, Pencil, Eye, Printer, Unlock, FileCheck2, Sparkles, ArrowRightLeft, Upload, Download, X, Paperclip, FileText
} from 'lucide-react'

const statusVariant: Record<string, 'outline' | 'secondary' | 'default'> = {
  draft: 'outline', sent: 'default', paid: 'secondary',
}

// Module-level so the option sources keep one identity across renders.
const jobOrderLookup = invoicableJobOrderLookup()
const activeClientLookup = clientLookup(true)

const jobOrderLabel = (jo?: Invoice['job_order']) => (jo ? `${jo.jo_number} · ${jo.vessel_name}` : '—')

const emptyHeader = {
  jobOrderId: '', clientId: '', invoiceNumber: '', type: 'proforma', currency: 'USD',
  invoiceDate: '', billedTo: '', notes: '',
}

/** One spatie/laravel-activitylog row as GET /invoices/{id}/activities returns it. */
interface ActivityLog {
  id: string | number
  description: string
  created_at: string
  causer?: { name: string } | null
}

function ActivityLogViewer({ invoiceId }: { invoiceId: string }) {
  const { t } = useTranslation()
  const { data, isLoading } = useQuery({
    queryKey: ['invoice-activities', invoiceId],
    queryFn: async () => (await api.get<{ data: ActivityLog[] }>(`/invoices/${invoiceId}/activities`)).data.data,
  })

  if (isLoading) return <div className="p-4 text-center text-sm text-muted-foreground">{t('common.loading')}</div>
  if (!data || data.length === 0) return <div className="p-4 text-center text-sm text-muted-foreground">{t('invoices.noActivity')}</div>

  return (
    <div className="space-y-4 pt-2 max-h-[60vh] overflow-y-auto">
      {data.map((log) => (
        <div key={log.id} className="text-sm border-b pb-2">
          <div className="flex justify-between items-center mb-1">
            <span className="font-semibold">{log.causer?.name ?? t('invoices.system')}</span>
            <span className="text-xs text-muted-foreground">{new Date(log.created_at).toLocaleString()}</span>
          </div>
          <div className="text-muted-foreground">{log.description}</div>
        </div>
      ))}
    </div>
  )
}

export default function InvoicesPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const canWrite = useCan('invoices.manage')
  const canDelete = useCan('invoices.delete')
  const [deleting, setDeleting] = useState<Invoice | null>(null)

  const [status, setStatus] = useState(params.get('status') ?? 'all')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')

  // Deep-link from the board's "Create invoice" shortcut: open the create
  // dialog pre-filled on first render (lazy init — no effect needed).
  // portCallId: links written before B3. Remove in B4 with the API alias.
  const prefillJobOrderId = canWrite ? (params.get('jobOrderId') ?? params.get('portCallId')) : null
  const [dialogOpen, setDialogOpen] = useState(() => !!prefillJobOrderId)
  const [editing, setEditing] = useState<Invoice | null>(null)
  const [header, setHeader] = useState(() => prefillJobOrderId
    ? { ...emptyHeader, jobOrderId: prefillJobOrderId, clientId: params.get('clientId') ?? '', billedTo: params.get('billedTo') ?? '' }
    : emptyHeader)
  const [lines, setLines] = useState<InvoiceLine[]>([{ description: '', amount: '' }])
  const [viewing, setViewing] = useState<Invoice | null>(null)
  // Only what the user types counts: ids and uploaded attachments are already saved server-side.
  const dirty = useDirty(dialogOpen, {
    header,
    lines: lines.map((l) => ({ description: l.description, amount: l.amount, cost: l.cost ?? '', category_id: l.category_id ?? null })),
  })

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['invoices', { status, page, search }],
    queryFn: async () => (await api.get<Paginated<Invoice>>('/invoices', {
      params: {
        status: status === 'all' ? undefined : status,
        page,
        search: search || undefined,
      },
    })).data,
  })

  const { data: categories = [], isLoading: categoriesLoading, isError: categoriesError, refetch: refetchCategories } = useQuery({
    queryKey: ['invoice-line-categories'],
    queryFn: async () => (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data.data,
  })
  const categoryOptions = useMemo(() => categories.map(categoryToOption), [categories])

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['invoices'] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
  }

  const save = useMutation({
    mutationFn: () => {
      const payload = { ...header, lines: lines.filter((l) => l.description.trim() !== '') }
      return editing ? api.put(`/invoices/${editing.id}`, payload) : api.post('/invoices', payload)
    },
    onSuccess: () => { toast.success(t('common.saved')); setDialogOpen(false); invalidate() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const setInvoiceStatus = useMutation({
    mutationFn: ({ invoice, next }: { invoice: Invoice; next: string }) =>
      api.post(`/invoices/${invoice.id}/status`, { status: next }),
    onSuccess: () => { toast.success(t('common.saved')); invalidate() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const destroy = useMutation({
    mutationFn: (invoice: Invoice) => api.delete(`/invoices/${invoice.id}`),
    onSuccess: () => { toast.success(t('common.deleted')); setDeleting(null); invalidate() },
    onError: (e) => { toast.error(getErrorMessage(e, t('common.error'))); setDeleting(null) },
  })

  const convertToFinal = useMutation({
    mutationFn: (invoice: Invoice) => api.post(`/invoices/${invoice.id}/convert-to-final`),
    onSuccess: () => { toast.success(t('common.saved')); invalidate() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const [splittingLine, setSplittingLine] = useState<InvoiceLine | null>(null)
  const [targetInvoiceId, setTargetInvoiceId] = useState('')

  const { data: jobOrderInvoices = [] } = useQuery({
    queryKey: ['invoices', 'jobOrder', header.jobOrderId],
    queryFn: async () => {
      if (!header.jobOrderId) return []
      const res = await api.get<Paginated<Invoice>>('/invoices', {
        params: { jobOrderId: header.jobOrderId, perPage: 50 },
      })
      return res.data.data
    },
    enabled: !!header.jobOrderId && !!splittingLine,
  })

  const splitLine = useMutation({
    mutationFn: () => api.put(`/invoice-lines/${splittingLine!.id}`, {
      invoice_id: targetInvoiceId,
      description: splittingLine!.description,
      category_id: splittingLine!.category_id || null,
      cost: splittingLine!.cost || 0,
      amount: splittingLine!.amount || 0,
    }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      setLines((ls) => ls.filter((l) => l.id !== splittingLine!.id))
      setSplittingLine(null)
      setTargetInvoiceId('')
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const uploadAttachment = useMutation({
    mutationFn: async ({ lineId, file }: { lineId: string; file: File }) => {
      const formData = new FormData()
      formData.append('file', file)
      return api.post<{ data: InvoiceLineAttachment }>(`/invoice-lines/${lineId}/attachments`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
    },
    onSuccess: (res, { lineId }) => {
      toast.success(t('common.saved'))
      setLines((ls) => ls.map((l) => l.id === lineId ? { ...l, attachments: [...(l.attachments || []), res.data.data] } : l))
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const deleteAttachment = useMutation({
    mutationFn: (attachmentId: string) => api.delete(`/invoice-line-attachments/${attachmentId}`),
    onSuccess: (_, attachmentId) => {
      toast.success(t('common.deleted'))
      setLines((ls) => ls.map((l) => ({
        ...l,
        attachments: l.attachments?.filter((a) => a.id !== attachmentId)
      })))
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => {
    setEditing(null); setHeader(emptyHeader); setLines([{ description: '', amount: '', cost: '', category_id: null }]); setDialogOpen(true)
  }
  const openEdit = (inv: Invoice) => {
    setEditing(inv)
    setHeader({
      jobOrderId: inv.job_order_id, clientId: inv.client_id ?? '', invoiceNumber: inv.invoice_number,
      type: inv.type, currency: inv.currency, invoiceDate: inv.invoice_date ?? '',
      billedTo: inv.billed_to ?? '', notes: inv.notes ?? '',
    })
    setLines((inv.lines ?? []).map((l) => ({ id: l.id, description: l.description, amount: l.amount, cost: l.cost, category_id: l.category_id, attachments: l.attachments })))
    setDialogOpen(true)
  }

  // Strip the deep-link params from the URL once consumed (navigation only,
  // no React state) so a refresh doesn't reopen the dialog.
  useEffect(() => {
    if (prefillJobOrderId) setParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const suggestNumber = async () => {
    try {
      const { data } = await api.get<{ data: { number: string } }>('/invoices/next-number')
      setHeader((h) => ({ ...h, invoiceNumber: data.data.number }))
    } catch (e) {
      toast.error(getErrorMessage(e, t('common.error')))
    }
  }

  const renderActions = (inv: Invoice) => (
    <>
      <DropdownMenuItem onClick={() => setViewing(inv)}>
        <Eye className="mr-2 size-4" /> {t('common.view')}
      </DropdownMenuItem>
      {canWrite && inv.status === 'draft' && (
        <DropdownMenuItem onClick={() => openEdit(inv)}>
          <Pencil className="mr-2 size-4" /> {t('common.edit')}
        </DropdownMenuItem>
      )}
      {canWrite && inv.type === 'proforma' && (
        <DropdownMenuItem onClick={() => convertToFinal.mutate(inv)}>
          <FileCheck2 className="mr-2 size-4" /> {t('invoices.convertToFinal')}
        </DropdownMenuItem>
      )}
      {canWrite && inv.status === 'draft' && (
        <DropdownMenuItem onClick={() => setInvoiceStatus.mutate({ invoice: inv, next: 'sent' })}>
          <Send className="mr-2 size-4" /> {t('invoices.markSent')}
        </DropdownMenuItem>
      )}
      {canWrite && inv.status === 'sent' && (
        <DropdownMenuItem onClick={() => setInvoiceStatus.mutate({ invoice: inv, next: 'paid' })}>
          <CheckCircle2 className="mr-2 size-4" /> {t('invoices.markPaid')}
        </DropdownMenuItem>
      )}
      {canWrite && (inv.status === 'paid' || inv.status === 'sent') && (
        <DropdownMenuItem onClick={() => setInvoiceStatus.mutate({ invoice: inv, next: 'draft' })}>
          <Unlock className="mr-2 size-4" /> {t('invoices.revertToDraft')}
        </DropdownMenuItem>
      )}
      {canDelete && inv.status !== 'paid' && (
        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleting(inv)}>
          <Trash2 className="mr-2 size-4" /> {t('common.delete')}
        </DropdownMenuItem>
      )}
    </>
  )

  const handleExport = async (format: 'xlsx' | 'pdf') => {
    try {
      const res = await api.get('/invoices/export', {
        params: { format },
        responseType: 'blob',
      })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `invoices.${format}`)
      document.body.appendChild(link)
      link.click()
      link.parentNode?.removeChild(link)
      window.URL.revokeObjectURL(url)
    } catch {
      // The response is a blob, so there is no JSON error message to show.
      toast.error(t('invoices.exportFailed'))
    }
  }

  const rows = data?.data ?? []
  const linesTotal = lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0)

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
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => handleExport('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExport('pdf')}>PDF (.pdf)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canWrite && (
            <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('invoices.newInvoice')}</Button>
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
          </TabsList>
        </Tabs>
        <Input className="max-w-xs" placeholder={t('common.search')} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
      </div>

      <div className="rounded-md border hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('invoices.number')}</TableHead>
              <TableHead>{t('invoices.jobOrder')}</TableHead>
              <TableHead>{t('invoices.billedTo')}</TableHead>
              <TableHead>{t('invoices.type')}</TableHead>
              <TableHead className="text-right">{t('invoices.total')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="w-10" />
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
              <TableRow key={inv.id}>
                <TableCell className="font-medium">{inv.invoice_number}</TableCell>
                <TableCell>{jobOrderLabel(inv.job_order)}</TableCell>
                <TableCell>{inv.billed_to ?? inv.client?.name ?? '—'}</TableCell>
                <TableCell>{t(`invoices.${inv.type}`)}</TableCell>
                <TableCell className="text-right font-medium">{formatMoney(inv.currency, inv.total)}</TableCell>
                <TableCell><Badge variant={statusVariant[inv.status]}>{t(`invoices.${inv.status}`)}</Badge></TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-8"><MoreHorizontal className="size-4" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {renderActions(inv)}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Mobile Card Layout */}
      <div className="grid grid-cols-1 gap-4 md:hidden">
        {isLoading && (
          Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-md" />
          ))
        )}
        {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}
        {!isLoading && !isError && rows.length === 0 && (
          <div className="h-48">
            <EmptyState icon={<FileText />} title={t('common.noData')} description={t('invoices.noInvoices')} />
          </div>
        )}
        {rows.map((inv) => (
          <div key={inv.id} className="flex flex-col gap-2 rounded-md border p-4 shadow-sm bg-card">
            <div className="flex justify-between items-start">
              <div className="font-medium text-base">{inv.invoice_number}</div>
              <Badge variant={statusVariant[inv.status]}>{t(`invoices.${inv.status}`)}</Badge>
            </div>
            <div className="text-sm text-muted-foreground flex justify-between">
              <div>{jobOrderLabel(inv.job_order)}</div>
              <div>{t(`invoices.${inv.type}`)}</div>
            </div>
            <div className="text-sm text-muted-foreground">
              {inv.billed_to ?? inv.client?.name ?? '—'}
            </div>
            <div className="flex justify-between items-end mt-2">
              <div className="font-semibold">{formatMoney(inv.currency, inv.total)}</div>
              <div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-8"><MoreHorizontal className="size-4" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {renderActions(inv)}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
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

      {/* Create / edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? t('invoices.editInvoice') : t('invoices.newInvoice')}</DialogTitle>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="grid gap-2">
                <Label>{t('invoices.number')} *</Label>
                <div className="flex gap-1">
                  <Input required value={header.invoiceNumber} onChange={(e) => setHeader((h) => ({ ...h, invoiceNumber: e.target.value }))} />
                  <Button type="button" variant="outline" size="icon" title={t('invoices.suggestNumber')} onClick={suggestNumber}>
                    <Sparkles className="size-4" />
                  </Button>
                </div>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label>{t('invoices.jobOrder')} *</Label>
                <SearchableSelect
                  {...jobOrderLookup}
                  aria-label={t('invoices.jobOrder')}
                  placeholder="—"
                  value={header.jobOrderId || null}
                  onChange={(v) => setHeader((h) => ({ ...h, jobOrderId: v ?? '' }))}
                />
              </div>
              <div className="grid gap-2">
                <Label>{t('invoices.type')}</Label>
                <Select value={header.type} onValueChange={(v) => setHeader((h) => ({ ...h, type: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="proforma">{t('invoices.proforma')}</SelectItem>
                    <SelectItem value="final">{t('invoices.final')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t('invoices.currency')}</Label>
                <Select value={header.currency} onValueChange={(v) => setHeader((h) => ({ ...h, currency: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="SGD">SGD</SelectItem>
                    <SelectItem value="IDR">IDR</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t('invoices.invoiceDate')}</Label>
                <Input type="date" value={header.invoiceDate} onChange={(e) => setHeader((h) => ({ ...h, invoiceDate: e.target.value }))} />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label>{t('invoices.client')}</Label>
                <SearchableSelect
                  {...activeClientLookup}
                  aria-label={t('invoices.client')}
                  placeholder="—"
                  clearable
                  value={header.clientId || null}
                  onChange={(v, option) => setHeader((h) => ({ ...h, clientId: v ?? '', billedTo: h.billedTo || (option?.label ?? '') }))}
                />
              </div>
              <div className="grid gap-2">
                <Label>{t('invoices.billedTo')}</Label>
                <Input value={header.billedTo} onChange={(e) => setHeader((h) => ({ ...h, billedTo: e.target.value }))} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-base">{t('invoices.lines')}</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { description: '', amount: '', cost: '', category_id: null }])}>
                  <Plus className="mr-1 size-4" /> {t('invoices.addLine')}
                </Button>
              </div>
              {lines.map((l, i) => (
                <div key={i} className="flex flex-col gap-2 p-2 border rounded-md mb-2">
                  <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
                    <Input
                      className="flex-1 min-w-[200px]"
                      placeholder={t('invoices.description')}
                      value={l.description}
                      onChange={(e) => setLines((ls) => ls.map((x, idx) => idx === i ? { ...x, description: e.target.value } : x))}
                    />
                    <SearchableSelect
                      className="w-[160px]"
                      aria-label={t('invoices.category')}
                      placeholder={t('invoices.noCategory')}
                      options={categoryOptions}
                      isLoading={categoriesLoading}
                      isError={categoriesError}
                      onRetry={() => void refetchCategories()}
                      clearable
                      value={l.category_id || null}
                      onChange={(v) => setLines((ls) => ls.map((x, idx) => idx === i ? { ...x, category_id: v } : x))}
                    />
                    <Input
                      className="w-28"
                      type="number"
                      step="0.01"
                      placeholder={t('invoices.costOptional')}
                      value={l.cost ?? ''}
                      onChange={(e) => setLines((ls) => ls.map((x, idx) => idx === i ? { ...x, cost: e.target.value } : x))}
                    />
                    <Input
                      className="w-32"
                      type="number"
                      step="0.01"
                      placeholder={t('invoices.amount')}
                      value={l.amount}
                      onChange={(e) => setLines((ls) => ls.map((x, idx) => idx === i ? { ...x, amount: e.target.value } : x))}
                    />
                    {lines.length > 1 && (
                      <Button type="button" variant="ghost" size="icon" className="text-destructive shrink-0" onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}>
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                    {l.id && (
                      <Button type="button" variant="ghost" size="icon" className="shrink-0 text-blue-500" title={t('invoices.moveLine')} onClick={() => setSplittingLine(l)}>
                        <ArrowRightLeft className="size-4" />
                      </Button>
                    )}
                  </div>
                  {l.id && (
                    <div className="flex flex-col gap-1 pl-1 pr-1 pb-1">
                      <div className="flex items-center gap-2">
                        <Label className="text-xs text-muted-foreground flex items-center gap-1"><Paperclip className="size-3" /> {t('invoices.attachments')}</Label>
                        <Label className="cursor-pointer mb-0">
                          <input
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0]
                              if (file && l.id) uploadAttachment.mutate({ lineId: l.id, file })
                              e.target.value = ''
                            }}
                          />
                          <Badge variant="outline" className="cursor-pointer hover:bg-accent"><Upload className="size-3 mr-1" /> {t('common.upload')}</Badge>
                        </Label>
                      </div>
                      <div className="flex flex-wrap gap-2 mt-1">
                        {l.attachments?.map((att) => (
                          <div key={att.id} className="flex items-center gap-1 border rounded-md px-2 py-1 bg-muted/50 text-xs">
                            <span className="truncate max-w-[200px]" title={att.file_name}>{att.file_name}</span>
                            <button type="button" title={t('common.download')} className="text-blue-500 hover:text-blue-600 inline-flex items-center" onClick={async () => {
                              try {
                                const { data } = await api.get<{ url: string }>(`/invoice-line-attachments/${att.id}/download`)
                                window.open(data.url, '_blank')
                              } catch {
                                toast.error(t('invoices.downloadFailed'))
                              }
                            }}>
                              <Download className="size-3" />
                            </button>
                            <button type="button" className="text-destructive hover:text-red-600 inline-flex items-center" title={t('common.delete')} onClick={() => deleteAttachment.mutate(att.id)}>
                              <X className="size-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <p className="text-right text-sm font-medium pt-2">
                {t('invoices.total')}: {formatMoney(header.currency, linesTotal)}
              </p>
            </div>

            <div className="grid gap-2">
              <Label>{t('common.notes')}</Label>
              <Textarea rows={2} value={header.notes} onChange={(e) => setHeader((h) => ({ ...h, notes: e.target.value }))} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending || !header.jobOrderId || !header.invoiceNumber}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Split dialog */}
      <Dialog open={!!splittingLine} onOpenChange={(o) => !o && setSplittingLine(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('invoices.moveLineTitle')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm">{t('invoices.moveLinePrompt')}</p>
            <p className="text-sm font-semibold">{splittingLine?.description}</p>
            <Select value={targetInvoiceId} onValueChange={setTargetInvoiceId}>
              <SelectTrigger>
                <SelectValue placeholder={t('invoices.moveLineTarget')} />
              </SelectTrigger>
              <SelectContent>
                {jobOrderInvoices.filter(inv => inv.id !== editing?.id && inv.status !== 'paid').map((inv) => (
                  <SelectItem key={inv.id} value={inv.id}>{inv.invoice_number} ({t(`invoices.${inv.type}`)})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSplittingLine(null)}>{t('common.cancel')}</Button>
            <Button disabled={!targetInvoiceId || splitLine.isPending} onClick={() => splitLine.mutate()}>
              {t('invoices.moveLineConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail / print view */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="print-area max-h-[92svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('invoices.viewInvoice')}</DialogTitle>
          </DialogHeader>
          {viewing && (
            <Tabs defaultValue="details">
              <TabsList className="mb-4 no-print">
                <TabsTrigger value="details">{t('invoices.tabDetails')}</TabsTrigger>
                <TabsTrigger value="activity">{t('invoices.tabActivity')}</TabsTrigger>
              </TabsList>
              <TabsContent value="details" className="space-y-4 text-sm">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-lg font-semibold">PT. AST</p>
                    <p className="text-muted-foreground">{t(`invoices.${viewing.type}`)} · {t(`invoices.${viewing.status}`)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-semibold">{viewing.invoice_number}</p>
                    <p className="text-muted-foreground">{formatDate(viewing.invoice_date)}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                  <div><span className="text-muted-foreground">{t('invoices.billedTo')}:</span> {viewing.billed_to ?? viewing.client?.name ?? '—'}</div>
                  <div><span className="text-muted-foreground">{t('invoices.jobOrder')}:</span> {jobOrderLabel(viewing.job_order)}</div>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('invoices.description')}</TableHead>
                      <TableHead className="text-right">{t('invoices.amount')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(viewing.lines ?? []).map((l) => (
                      <TableRow key={l.id ?? l.description}>
                        <TableCell>
                          <div className="whitespace-pre-wrap">{l.description}</div>
                          {l.attachments && l.attachments.length > 0 && (
                            <div className="flex flex-wrap gap-2 mt-2 no-print">
                              {l.attachments.map((att) => (
                                <div key={att.id} className="flex items-center gap-1 border rounded-md px-2 py-1 bg-muted/50 text-xs">
                                  <span className="truncate max-w-[200px]" title={att.file_name}>{att.file_name}</span>
                                  <button type="button" title={t('common.download')} className="text-blue-500 hover:text-blue-600 inline-flex items-center" onClick={async () => {
                                    try {
                                      const { data } = await api.get<{ url: string }>(`/invoice-line-attachments/${att.id}/download`)
                                      window.open(data.url, '_blank')
                                    } catch {
                                      toast.error(t('invoices.downloadFailed'))
                                    }
                                  }}>
                                    <Download className="size-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right align-top">{formatMoney(viewing.currency, l.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="text-right text-base font-semibold">
                  {t('invoices.total')}: {formatMoney(viewing.currency, viewing.total)}
                </p>
                {viewing.notes && <p className="whitespace-pre-wrap text-muted-foreground">{viewing.notes}</p>}
              </TabsContent>
              <TabsContent value="activity" className="no-print">
                <ActivityLogViewer invoiceId={viewing.id} />
              </TabsContent>
            </Tabs>
          )}
          <DialogFooter className="no-print">
            <Button variant="outline" onClick={() => setViewing(null)}>{t('common.close')}</Button>
            <Button onClick={() => window.print()}><Printer className="mr-1 size-4" /> {t('common.print')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('invoices.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleting?.invoice_number}</span> — {t('invoices.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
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
