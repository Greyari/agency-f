import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import { categoryToOption, clientLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import { useCanWriteOps, useCanWriteFinance, useCanWritePR, useIsAdmin } from '@/store/auth'
import type { InvoiceSummary, Paginated, PortCall, InvoiceLineCategory } from '@/types'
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
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { QueryError } from '@/components/ui/query-error'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { Plus, Eye, Anchor, Ship as ShipIcon, XCircle, MessageSquarePlus, ReceiptText, FilePlus, ClipboardList, Pencil, Trash2 } from 'lucide-react'

// Module-level so the option source keeps one identity across renders.
const activeClientLookup = clientLookup(true)

const emptyForm = {
  vesselName: '', flag: '', grt: '', ownerId: '', ownerName: '',
  eta: '', etd: '', location: '', superintendent: '', picInternal: '', notes: '',
}

const invoiceChipVariant: Record<string, 'outline' | 'secondary' | 'default'> = {
  draft: 'outline', sent: 'default', paid: 'secondary',
}

/**
 * The most advanced invoice on a call drives the row chip. Every call is born with an
 * empty master draft, so a draft only counts once it has a line.
 */
function bestInvoice(invoices?: InvoiceSummary[]): InvoiceSummary | null {
  const started = (invoices ?? []).filter((i) => i.status !== 'draft' || i.lines_count > 0)
  if (!started.length) return null
  const rank = { paid: 3, sent: 2, draft: 1 }
  return [...started].sort((a, b) => rank[b.status] - rank[a.status])[0]
}

export default function BoardPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const canWrite = useCanWriteOps()
  const canInvoice = useCanWriteFinance()
  const canPR = useCanWritePR()
  const isAdmin = useIsAdmin()

  const [status, setStatus] = useState(params.get('status') ?? 'enquiry')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')

  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [editing, setEditing] = useState<PortCall | null>(null)
  const [deleting, setDeleting] = useState<PortCall | null>(null)
  const [detail, setDetail] = useState<PortCall | null>(null)
  const [followUpNote, setFollowUpNote] = useState('')
  const [requestDesc, setRequestDesc] = useState('')
  const [requestCat, setRequestCat] = useState('')
  const dirty = useDirty(dialogOpen, form)

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['port-calls', { status, page, search }],
    queryFn: async () => (await api.get<Paginated<PortCall>>('/port-calls', {
      params: { status, page, search: search || undefined },
    })).data,
  })

  const { data: categories = [], isLoading: categoriesLoading, isError: categoriesError, refetch: refetchCategories } = useQuery({
    queryKey: ['invoice-line-categories'],
    queryFn: async () => (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data.data,
  })
  const categoryOptions = useMemo(() => categories.map(categoryToOption), [categories])

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['port-calls'] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
  }

  // The PUT rewrites every header field it is sent, so the edit form always sends them all.
  // Status moves only through the lifecycle buttons; the vessel is edited on its own page.
  const save = useMutation({
    mutationFn: () => editing
      ? api.put(`/port-calls/${editing.id}`, form)
      : api.post('/port-calls', { ...form, status }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDialogOpen(false)
      setEditing(null)
      setForm(emptyForm)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const destroy = useMutation({
    mutationFn: (call: PortCall) => api.delete(`/port-calls/${call.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleting(null)
      setDetail(null)
      invalidate()
    },
    onError: (e) => { toast.error(getErrorMessage(e, t('common.error'))); setDeleting(null) },
  })

  const openCreate = () => { setEditing(null); setForm(emptyForm); setDialogOpen(true) }
  const openEdit = (call: PortCall) => {
    setDetail(null)
    setEditing(call)
    setForm({
      vesselName: call.vessel_name, flag: call.vessel?.flag ?? '', grt: call.vessel?.grt ?? '',
      ownerId: call.owner_id ?? '', ownerName: call.owner_name ?? '',
      eta: call.eta ?? '', etd: call.etd ?? '', location: call.location ?? '',
      superintendent: call.superintendent ?? '', picInternal: call.pic_internal ?? '', notes: call.notes ?? '',
    })
    setDialogOpen(true)
  }

  const setCallStatus = useMutation({
    mutationFn: ({ call, next }: { call: PortCall; next: string }) =>
      api.post(`/port-calls/${call.id}/status`, { status: next }),
    onSuccess: () => { toast.success(t('common.saved')); setDetail(null); invalidate() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const addFollowUp = useMutation({
    mutationFn: (call: PortCall) => api.post(`/port-calls/${call.id}/follow-ups`, {
      date: new Date().toISOString().slice(0, 10),
      note: followUpNote,
    }),
    onSuccess: ({ data }) => {
      toast.success(t('common.saved'))
      setFollowUpNote('')
      setDetail(data.data)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const addRequest = useMutation({
    mutationFn: (call: PortCall) => api.post(`/port-calls/${call.id}/requests`, {
      description: requestDesc,
      category_id: (!requestCat || requestCat === 'none') ? null : requestCat,
    }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      setRequestDesc('')
      setRequestCat('')
      // Cannot set detail directly here unless backend returns the full PortCall, but we can just invalidate.
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const goCreateInvoice = (call: PortCall) => {
    const params = new URLSearchParams({ portCallId: call.id })
    if (call.owner_name) params.set('billedTo', call.owner_name)
    if (call.owner_id) params.set('clientId', call.owner_id)
    navigate(`/invoices?${params.toString()}`)
  }

  const rows = data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('board.title')}</h1>
          {data && <p className="text-sm text-muted-foreground">{t('common.total', { count: data.total })}</p>}
        </div>
        {canWrite && (
          <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('board.newCall')}</Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <TabsList>
            <TabsTrigger value="enquiry">{t('board.enquiry')}</TabsTrigger>
            <TabsTrigger value="ongoing">{t('board.ongoing')}</TabsTrigger>
            <TabsTrigger value="departed">{t('board.departed')}</TabsTrigger>
            <TabsTrigger value="lost">{t('board.lost')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input className="max-w-xs" placeholder={t('common.search')} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
      </div>

      <div className="rounded-md border hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('board.vessel')}</TableHead>
              <TableHead>{t('board.client')}</TableHead>
              <TableHead>{t('board.eta')}</TableHead>
              <TableHead>{t('board.etd')}</TableHead>
              <TableHead>{t('board.superintendent')}</TableHead>
              <TableHead>{t('board.pic')}</TableHead>
              <TableHead>{t('board.invoiceStatus')}</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={8} className="py-4"><Skeleton className="h-6 w-full" /></TableCell>
                </TableRow>
              ))
            )}
            {isError && !isLoading && (
              <TableRow><TableCell colSpan={8}><QueryError onRetry={() => void refetch()} /></TableCell></TableRow>
            )}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="h-48">
                  <EmptyState icon={<ClipboardList />} title={t('common.noData')} description={t('board.noCalls')} />
                </TableCell>
              </TableRow>
            )}
            {rows.map((c) => {
              const inv = bestInvoice(c.invoices)
              return (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    {c.vessel_name}
                    {c.vessel?.flag && <span className="ml-1 text-xs text-muted-foreground">({c.vessel.flag})</span>}
                  </TableCell>
                  <TableCell>{c.owner_name ?? '—'}</TableCell>
                  <TableCell>{formatDate(c.eta)}</TableCell>
                  <TableCell>{formatDate(c.etd)}</TableCell>
                  <TableCell>{c.superintendent ?? '—'}</TableCell>
                  <TableCell>{c.pic_internal ?? '—'}</TableCell>
                  <TableCell>
                    {inv
                      ? <Badge variant={invoiceChipVariant[inv.status]}>{t(`invoices.${inv.status}`)}</Badge>
                      : <span className="text-xs text-muted-foreground">{t('board.notInvoiced')}</span>}
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" onClick={() => setDetail(c)}>
                      <Eye className="mr-1 size-4" /> {t('board.details')}
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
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
            <EmptyState icon={<ClipboardList />} title={t('common.noData')} description={t('board.noCalls')} />
          </div>
        )}
        {rows.map((c) => {
          const inv = bestInvoice(c.invoices)
          return (
            <div key={c.id} className="flex flex-col gap-2 rounded-md border p-4 shadow-sm bg-card">
              <div className="flex justify-between items-start">
                <div className="font-medium text-base">
                  {c.vessel_name}
                  {c.vessel?.flag && <span className="ml-1 text-xs text-muted-foreground">({c.vessel.flag})</span>}
                </div>
                {inv
                  ? <Badge variant={invoiceChipVariant[inv.status]}>{t(`invoices.${inv.status}`)}</Badge>
                  : <span className="text-xs text-muted-foreground">{t('board.notInvoiced')}</span>}
              </div>
              <div className="text-sm text-muted-foreground flex justify-between">
                <div>{t('board.eta')}: {formatDate(c.eta)}</div>
                <div>{t('board.etd')}: {formatDate(c.etd)}</div>
              </div>
              <div className="text-sm text-muted-foreground">
                {c.owner_name ?? '—'}
              </div>
              <div className="flex justify-end mt-2">
                <Button variant="ghost" size="sm" onClick={() => setDetail(c)}>
                  <Eye className="mr-1 size-4" /> {t('board.details')}
                </Button>
              </div>
            </div>
          )
        })}
      </div>

      {data && data.last_page > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">{t('common.pageOf', { page: data.current_page, last: data.last_page })}</span>
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('common.previous')}</Button>
          <Button variant="outline" size="sm" disabled={page >= data.last_page} onClick={() => setPage((p) => p + 1)}>{t('common.next')}</Button>
        </div>
      )}

      {/* New / edit call dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? t('board.editCall') : t('board.newCall')}</DialogTitle>
            {editing && <DialogDescription>{t('board.vesselEditedElsewhere')}</DialogDescription>}
          </DialogHeader>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="grid gap-2">
              <Label>{t('board.vessel')} *</Label>
              <Input required disabled={!!editing} value={form.vesselName} onChange={(e) => setForm((f) => ({ ...f, vesselName: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.client')}</Label>
              <SearchableSelect
                {...activeClientLookup}
                aria-label={t('board.client')}
                placeholder={t('board.noClient')}
                clearable
                value={form.ownerId || null}
                onChange={(v, option) => setForm((f) => ({ ...f, ownerId: v ?? '', ownerName: option?.label ?? '' }))}
              />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.flag')}</Label>
              <Input disabled={!!editing} value={form.flag} onChange={(e) => setForm((f) => ({ ...f, flag: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.grt')}</Label>
              <Input disabled={!!editing} value={form.grt} onChange={(e) => setForm((f) => ({ ...f, grt: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.eta')}</Label>
              <Input type="date" value={form.eta} onChange={(e) => setForm((f) => ({ ...f, eta: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.etd')}</Label>
              <Input type="date" value={form.etd} onChange={(e) => setForm((f) => ({ ...f, etd: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.location')}</Label>
              <Input value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.superintendent')}</Label>
              <Input value={form.superintendent} onChange={(e) => setForm((f) => ({ ...f, superintendent: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('board.pic')}</Label>
              <Input value={form.picInternal} onChange={(e) => setForm((f) => ({ ...f, picInternal: e.target.value }))} />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label>{t('common.notes')}</Label>
              <Textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </div>
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending || !form.vesselName}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Detail dialog: follow-ups + status transitions */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detail?.vessel_name}</DialogTitle>
            <DialogDescription>
              {detail?.owner_name ?? '—'} · {t('board.eta')} {formatDate(detail?.eta)} · {detail?.location ?? '—'} · {t('board.pic')} {detail?.pic_internal ?? '—'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Label>{t('board.followUps')}</Label>
            <div className="max-h-48 space-y-2 overflow-y-auto">
              {(detail?.follow_ups ?? []).length === 0 && <p className="text-sm text-muted-foreground">{t('common.noData')}</p>}
              {(detail?.follow_ups ?? []).map((f) => (
                <div key={f.id} className="rounded-md border p-2 text-sm">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline">{formatDate(f.follow_up_date)}</Badge>
                    <span className="text-xs text-muted-foreground">{f.created_by ?? ''}</span>
                  </div>
                  <p className="mt-1">{f.note}</p>
                </div>
              ))}
            </div>
            {canWrite && (
              <div className="flex gap-2">
                <Input placeholder={t('board.note')} value={followUpNote} onChange={(e) => setFollowUpNote(e.target.value)} />
                <Button
                  variant="outline"
                  disabled={!followUpNote.trim() || addFollowUp.isPending}
                  onClick={() => detail && addFollowUp.mutate(detail)}
                >
                  <MessageSquarePlus className="mr-1 size-4" /> {t('board.addFollowUp')}
                </Button>
              </div>
            )}
          </div>

          {canPR && detail?.status !== 'lost' && (
            <div className="space-y-3 pt-2 border-t mt-2">
              <Label>{t('board.requestSection')}</Label>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input placeholder={t('board.requestDescription')} value={requestDesc} onChange={(e) => setRequestDesc(e.target.value)} className="flex-1" />
                <SearchableSelect
                  className="w-full sm:w-[200px]"
                  aria-label={t('board.requestCategory')}
                  placeholder={t('board.requestCategory')}
                  options={categoryOptions}
                  isLoading={categoriesLoading}
                  isError={categoriesError}
                  onRetry={() => void refetchCategories()}
                  clearable
                  value={requestCat || null}
                  onChange={(v) => setRequestCat(v ?? '')}
                />
                <Button
                  variant="outline"
                  disabled={!requestDesc.trim() || addRequest.isPending}
                  onClick={() => detail && addRequest.mutate(detail)}
                >
                  <FilePlus className="mr-1 size-4" /> {t('board.addRequest')}
                </Button>
              </div>
            </div>
          )}

          <DialogFooter className="flex-wrap gap-2">
            {isAdmin && detail && (
              <Button variant="outline" className="text-destructive" onClick={() => setDeleting(detail)}>
                <Trash2 className="mr-1 size-4" /> {t('common.delete')}
              </Button>
            )}
            {canWrite && detail && (
              <Button variant="outline" onClick={() => openEdit(detail)}>
                <Pencil className="mr-1 size-4" /> {t('common.edit')}
              </Button>
            )}
            {canInvoice && detail && detail.status !== 'lost' && (
              <Button variant="outline" onClick={() => goCreateInvoice(detail)}>
                <ReceiptText className="mr-1 size-4" /> {t('board.createInvoice')}
              </Button>
            )}
            {canWrite && detail?.status === 'enquiry' && (
              <>
                <Button variant="outline" className="text-destructive" onClick={() => setCallStatus.mutate({ call: detail, next: 'lost' })}>
                  <XCircle className="mr-1 size-4" /> {t('board.markLost')}
                </Button>
                <Button onClick={() => setCallStatus.mutate({ call: detail, next: 'ongoing' })}>
                  <Anchor className="mr-1 size-4" /> {t('board.markOngoing')}
                </Button>
              </>
            )}
            {canWrite && detail?.status === 'ongoing' && (
              <Button onClick={() => setCallStatus.mutate({ call: detail, next: 'departed' })}>
                <ShipIcon className="mr-1 size-4" /> {t('board.markDeparted')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('board.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleting?.vessel_name}</span> — {t('board.confirmDeleteBody')}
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
