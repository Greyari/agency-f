import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatDate, formatMoney } from '@/lib/format'
import { useCanWriteFinance } from '@/store/auth'
import type { Client, Invoice, InvoiceLine, Paginated, PortCall } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
  MoreHorizontal, Plus, Trash2, Send, CheckCircle2, Pencil, Eye, Printer, Unlock, FileCheck2, Sparkles,
} from 'lucide-react'

const statusVariant: Record<string, 'outline' | 'secondary' | 'default'> = {
  draft: 'outline', sent: 'default', paid: 'secondary',
}

const emptyHeader = {
  portCallId: '', clientId: '', invoiceNumber: '', type: 'proforma', currency: 'USD',
  invoiceDate: '', billedTo: '', notes: '',
}

export default function InvoicesPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const canWrite = useCanWriteFinance()

  const [status, setStatus] = useState(params.get('status') ?? 'all')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')

  // Deep-link from the board's "Create invoice" shortcut: open the create
  // dialog pre-filled on first render (lazy init — no effect needed).
  const prefillPortCallId = canWrite ? params.get('portCallId') : null
  const [dialogOpen, setDialogOpen] = useState(() => !!prefillPortCallId)
  const [editing, setEditing] = useState<Invoice | null>(null)
  const [header, setHeader] = useState(() => prefillPortCallId
    ? { ...emptyHeader, portCallId: prefillPortCallId, clientId: params.get('clientId') ?? '', billedTo: params.get('billedTo') ?? '' }
    : emptyHeader)
  const [lines, setLines] = useState<InvoiceLine[]>([{ description: '', amount: '' }])
  const [viewing, setViewing] = useState<Invoice | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['invoices', { status, page, search }],
    queryFn: async () => (await api.get<Paginated<Invoice>>('/invoices', {
      params: {
        status: status === 'all' ? undefined : status,
        page,
        search: search || undefined,
      },
    })).data,
  })

  const { data: calls = [] } = useQuery({
    queryKey: ['port-calls', 'select'],
    queryFn: async () => {
      const [ongoing, departed] = await Promise.all([
        api.get<Paginated<PortCall>>('/port-calls', { params: { status: 'ongoing', perPage: 100 } }),
        api.get<Paginated<PortCall>>('/port-calls', { params: { status: 'departed', perPage: 100 } }),
      ])
      return [...ongoing.data.data, ...departed.data.data]
    },
  })

  const { data: clients = [] } = useQuery({
    queryKey: ['clients', { activeOnly: true }],
    queryFn: async () => (await api.get<{ data: Client[] }>('/clients', { params: { activeOnly: true } })).data.data,
  })

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['invoices'] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
    void qc.invalidateQueries({ queryKey: ['port-calls'] })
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

  const convertToFinal = useMutation({
    mutationFn: (invoice: Invoice) => api.post(`/invoices/${invoice.id}/convert-to-final`),
    onSuccess: () => { toast.success(t('common.saved')); invalidate() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => {
    setEditing(null); setHeader(emptyHeader); setLines([{ description: '', amount: '' }]); setDialogOpen(true)
  }
  const openEdit = (inv: Invoice) => {
    setEditing(inv)
    setHeader({
      portCallId: inv.port_call_id, clientId: inv.client_id ?? '', invoiceNumber: inv.invoice_number,
      type: inv.type, currency: inv.currency, invoiceDate: inv.invoice_date ?? '',
      billedTo: inv.billed_to ?? '', notes: inv.notes ?? '',
    })
    setLines((inv.lines ?? []).map((l) => ({ description: l.description, amount: l.amount })))
    setDialogOpen(true)
  }

  // Strip the deep-link params from the URL once consumed (navigation only,
  // no React state) so a refresh doesn't reopen the dialog.
  useEffect(() => {
    if (prefillPortCallId) setParams({}, { replace: true })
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

  const rows = data?.data ?? []
  const linesTotal = lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('invoices.title')}</h1>
          {data && <p className="text-sm text-muted-foreground">{t('common.total', { count: data.total })}</p>}
        </div>
        {canWrite && (
          <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('invoices.newInvoice')}</Button>
        )}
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

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('invoices.number')}</TableHead>
              <TableHead>{t('invoices.portCall')}</TableHead>
              <TableHead>{t('invoices.billedTo')}</TableHead>
              <TableHead>{t('invoices.type')}</TableHead>
              <TableHead className="text-right">{t('invoices.total')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">{t('common.loading')}</TableCell></TableRow>
            )}
            {!isLoading && rows.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">{t('common.noData')}</TableCell></TableRow>
            )}
            {rows.map((inv) => (
              <TableRow key={inv.id}>
                <TableCell className="font-medium">{inv.invoice_number}</TableCell>
                <TableCell>{inv.port_call?.vessel_name ?? '—'}</TableCell>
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
                      <DropdownMenuItem onClick={() => setViewing(inv)}>
                        <Eye className="mr-2 size-4" /> {t('invoices.view')}
                      </DropdownMenuItem>
                      {canWrite && inv.status !== 'paid' && (
                        <DropdownMenuItem onClick={() => openEdit(inv)}>
                          <Pencil className="mr-2 size-4" /> {t('common.edit')}
                        </DropdownMenuItem>
                      )}
                      {canWrite && inv.status === 'draft' && (
                        <DropdownMenuItem onClick={() => setInvoiceStatus.mutate({ invoice: inv, next: 'sent' })}>
                          <Send className="mr-2 size-4" /> {t('invoices.markSent')}
                        </DropdownMenuItem>
                      )}
                      {canWrite && inv.status === 'sent' && (
                        <>
                          <DropdownMenuItem onClick={() => setInvoiceStatus.mutate({ invoice: inv, next: 'paid' })}>
                            <CheckCircle2 className="mr-2 size-4" /> {t('invoices.markPaid')}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setInvoiceStatus.mutate({ invoice: inv, next: 'draft' })}>
                            <Unlock className="mr-2 size-4" /> {t('invoices.revertToDraft')}
                          </DropdownMenuItem>
                        </>
                      )}
                      {canWrite && inv.status === 'paid' && (
                        <DropdownMenuItem onClick={() => setInvoiceStatus.mutate({ invoice: inv, next: 'sent' })}>
                          <Unlock className="mr-2 size-4" /> {t('invoices.revertToSent')}
                        </DropdownMenuItem>
                      )}
                      {canWrite && inv.type === 'proforma' && (
                        <DropdownMenuItem onClick={() => convertToFinal.mutate(inv)}>
                          <FileCheck2 className="mr-2 size-4" /> {t('invoices.convertToFinal')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {data && data.last_page > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">{t('common.pageOf', { page: data.current_page, last: data.last_page })}</span>
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('common.previous')}</Button>
          <Button variant="outline" size="sm" disabled={page >= data.last_page} onClick={() => setPage((p) => p + 1)}>{t('common.next')}</Button>
        </div>
      )}

      {/* Create / edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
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
                <Label>{t('invoices.portCall')} *</Label>
                <Select value={header.portCallId || undefined} onValueChange={(v) => setHeader((h) => ({ ...h, portCallId: v }))}>
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    {calls.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.vessel_name} · {formatDate(c.eta)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                <Select
                  value={header.clientId || undefined}
                  onValueChange={(v) => setHeader((h) => ({ ...h, clientId: v, billedTo: h.billedTo || (clients.find((c) => c.id === v)?.name ?? '') }))}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t('invoices.billedTo')}</Label>
                <Input value={header.billedTo} onChange={(e) => setHeader((h) => ({ ...h, billedTo: e.target.value }))} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-base">{t('invoices.lines')}</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { description: '', amount: '' }])}>
                  <Plus className="mr-1 size-4" /> {t('invoices.addLine')}
                </Button>
              </div>
              {lines.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    className="flex-1"
                    placeholder={t('invoices.description')}
                    value={l.description}
                    onChange={(e) => setLines((ls) => ls.map((x, idx) => idx === i ? { ...x, description: e.target.value } : x))}
                  />
                  <Input
                    className="w-36"
                    type="number"
                    step="0.01"
                    placeholder={t('invoices.amount')}
                    value={l.amount}
                    onChange={(e) => setLines((ls) => ls.map((x, idx) => idx === i ? { ...x, amount: e.target.value } : x))}
                  />
                  {lines.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" className="text-destructive" onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}>
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              ))}
              <p className="text-right text-sm font-medium">
                {t('invoices.total')}: {formatMoney(header.currency, linesTotal)}
              </p>
            </div>

            <div className="grid gap-2">
              <Label>{t('common.notes')}</Label>
              <Textarea rows={2} value={header.notes} onChange={(e) => setHeader((h) => ({ ...h, notes: e.target.value }))} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending || !header.portCallId || !header.invoiceNumber}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Detail / print view */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="print-area max-h-[92svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('invoices.viewInvoice')}</DialogTitle>
          </DialogHeader>
          {viewing && (
            <div className="space-y-4 text-sm">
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
                <div><span className="text-muted-foreground">{t('invoices.portCall')}:</span> {viewing.port_call?.vessel_name ?? '—'}</div>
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
                      <TableCell className="whitespace-pre-wrap">{l.description}</TableCell>
                      <TableCell className="text-right">{formatMoney(viewing.currency, l.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-right text-base font-semibold">
                {t('invoices.total')}: {formatMoney(viewing.currency, viewing.total)}
              </p>
              {viewing.notes && <p className="whitespace-pre-wrap text-muted-foreground">{viewing.notes}</p>}
            </div>
          )}
          <DialogFooter className="no-print">
            <Button variant="outline" onClick={() => setViewing(null)}>{t('common.close')}</Button>
            <Button onClick={() => window.print()}><Printer className="mr-1 size-4" /> {t('common.print')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
