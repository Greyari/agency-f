import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Download, FileText, Settings2, X } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { eventKey, subjectKey } from '@/lib/audit'
import { formatDateTime } from '@/lib/format'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import type { AuditExportStatus, AuditItem, AgencyUser, Paginated } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { QueryError } from '@/components/ui/query-error'
import { SearchableSelect, type OptionsPage } from '@/components/ui/searchable-select'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

type Scope = 'activity' | 'admin'
const ANY = 'any'
const PAGE_SIZE = 25

const moduleVariant: Record<AuditItem['module'], 'outline' | 'secondary' | 'default'> = {
  auth: 'secondary', data: 'outline', export: 'outline', admin: 'default',
}

interface Filters { user: string; module: string; event: string; from: string; to: string; search: string }
const NO_FILTERS: Filters = { user: '', module: ANY, event: ANY, from: '', to: '', search: '' }

const userLookup = {
  queryKey: ['lookup', 'users'] as const,
  loadOptions: async ({ search, page }: { search: string; page: number }): Promise<OptionsPage> => {
    const { data } = await api.get<Paginated<AgencyUser>>('/users', { params: { search: search || undefined, page, perPage: 20 } })
    return {
      options: data.data.map((u) => ({ value: String(u.id), label: u.name, description: u.email })),
      hasMore: data.current_page < data.last_page,
    }
  },
}

/**
 * The audit trail. Two scopes that are never mixed: ordinary activity (sign-ins, record changes, exports) and the
 * administration trail (users, roles, permissions). Read-only; the only thing an administrator can change here is how
 * long rows are kept and what they export.
 */
export default function AuditPage() {
  const { t } = useTranslation()
  const [scope, setScope] = useState<Scope>('activity')
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState<AuditItem | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)

  const search = useDebouncedValue(filters.search, 300)
  const params = {
    scope,
    page,
    perPage: PAGE_SIZE,
    user: filters.user || undefined,
    module: scope === 'activity' && filters.module !== ANY ? filters.module : undefined,
    event: filters.event !== ANY ? filters.event : undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    search: search || undefined,
  }

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['audit-logs', params],
    queryFn: async () => (await api.get<Paginated<AuditItem>>('/audit/logs', { params })).data,
    placeholderData: keepPreviousData,
  })

  const { data: events = [] } = useQuery({
    queryKey: ['audit-events', scope],
    queryFn: async () => (await api.get<{ data: string[] }>('/audit/events', { params: { scope } })).data.data,
  })

  const change = (patch: Partial<Filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(1) }
  const changeScope = (next: string) => { setScope(next as Scope); setFilters(NO_FILTERS); setPage(1) }
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)

  const runExport = async (format: 'csv' | 'pdf') => {
    setExporting(format)
    try {
      const { user, module, event, from, to, search: text } = params
      let status = (await api.post<AuditExportStatus>('/audit/exports', { format, scope, user, module, event, from, to, search: text })).data
      // Small exports are ready at once; big ones are built by the queue worker.
      for (let tries = 0; status.status === 'queued' && tries < 80; tries++) {
        await new Promise((r) => setTimeout(r, 1500))
        status = (await api.get<AuditExportStatus>(`/audit/exports/${status.id}`)).data
      }
      if (status.status !== 'ready') throw new Error(status.error ?? t('audit.exportFailed'))

      const file = await api.get<Blob>(`/audit/exports/${status.id}/download`, { responseType: 'blob' })
      const url = URL.createObjectURL(file.data)
      const link = document.createElement('a')
      link.href = url
      link.download = `audit-${scope}.${format}`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      toast.success(t('audit.exported', { count: status.rows }))
    } catch (e) {
      toast.error(e instanceof Error && !('response' in e) ? e.message : getErrorMessage(e, t('audit.exportFailed')))
    } finally {
      setExporting(null)
    }
  }

  const rows = data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('audit.title')}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{t('audit.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setSettingsOpen(true)}><Settings2 className="mr-2 size-4" /> {t('audit.retention')}</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={exporting !== null}>
                <Download className="mr-2 size-4" /> {exporting ? t('audit.exporting') : t('audit.export')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void runExport('csv')}>CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void runExport('pdf')}>PDF</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Tabs value={scope} onValueChange={changeScope}>
        <TabsList>
          <TabsTrigger value="activity">{t('audit.scopeActivity')}</TabsTrigger>
          <TabsTrigger value="admin">{t('audit.scopeAdmin')}</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap items-end gap-3" role="search" aria-label={t('audit.filters')}>
        <div className="grid w-56 gap-1">
          <Label>{t('audit.user')}</Label>
          <SearchableSelect
            {...userLookup}
            aria-label={t('audit.user')}
            placeholder={t('audit.anyUser')}
            clearable
            value={filters.user || null}
            onChange={(v) => change({ user: v ?? '' })}
          />
        </div>
        {scope === 'activity' && (
          <div className="grid w-36 gap-1">
            <Label>{t('audit.module')}</Label>
            <Select value={filters.module} onValueChange={(v) => change({ module: v })}>
              <SelectTrigger aria-label={t('audit.module')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{t('audit.anyModule')}</SelectItem>
                {['auth', 'data', 'export'].map((m) => <SelectItem key={m} value={m}>{t(`audit.modules.${m}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="grid w-48 gap-1">
          <Label>{t('audit.event')}</Label>
          <Select value={filters.event} onValueChange={(v) => change({ event: v })}>
            <SelectTrigger aria-label={t('audit.event')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>{t('audit.anyEvent')}</SelectItem>
              {events.map((e) => <SelectItem key={e} value={e}>{t(eventKey(e), { defaultValue: e })}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="audit-from">{t('audit.from')}</Label>
          <Input id="audit-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => change({ from: e.target.value })} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="audit-to">{t('audit.to')}</Label>
          <Input id="audit-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => change({ to: e.target.value })} />
        </div>
        <div className="grid min-w-48 flex-1 gap-1">
          <Label htmlFor="audit-search">{t('common.search')}</Label>
          <Input id="audit-search" placeholder={t('audit.searchHint')} value={filters.search} onChange={(e) => change({ search: e.target.value })} />
        </div>
        {filtered && (
          <Button variant="ghost" onClick={() => { setFilters(NO_FILTERS); setPage(1) }}><X className="mr-1 size-4" /> {t('audit.clear')}</Button>
        )}
      </div>

      {data && <p className="text-sm text-muted-foreground">{t('common.total', { count: data.total })}</p>}

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('audit.time')}</TableHead>
              <TableHead>{t('audit.module')}</TableHead>
              <TableHead>{t('audit.event')}</TableHead>
              <TableHead>{t('audit.user')}</TableHead>
              <TableHead>{t('audit.address')}</TableHead>
              <TableHead>{t('audit.browser')}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && Array.from({ length: 4 }).map((_, i) => (
              <TableRow key={i}><TableCell colSpan={7} className="py-4"><Skeleton className="h-6 w-full" /></TableCell></TableRow>
            ))}
            {isError && !isLoading && <TableRow><TableCell colSpan={7}><QueryError onRetry={() => void refetch()} /></TableCell></TableRow>}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow><TableCell colSpan={7} className="h-40">
                <EmptyState icon={<FileText />} title={t('common.noData')} description={t('audit.none')} />
              </TableCell></TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id} data-testid="audit-row" className="cursor-pointer" onClick={() => setDetail(row)}>
                <TableCell className="whitespace-nowrap">{formatDateTime(row.created_at)}</TableCell>
                <TableCell><Badge variant={moduleVariant[row.module]}>{t(`audit.modules.${row.module}`)}</Badge></TableCell>
                <TableCell>
                  <div className="font-medium">{row.event ? t(eventKey(row.event), { defaultValue: row.event }) : '—'}</div>
                  <div className="max-w-md truncate text-xs text-muted-foreground">{row.description}</div>
                </TableCell>
                <TableCell>{row.causer ? <><div>{row.causer.name}</div><div className="text-xs text-muted-foreground">{row.causer.email}</div></> : <span className="text-muted-foreground">{t('audit.system')}</span>}</TableCell>
                <TableCell className="whitespace-nowrap">{row.ip_address ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap">{row.browser ?? '—'}</TableCell>
                <TableCell>
                  <Button variant="ghost" size="sm" aria-label={t('audit.details')} onClick={(e) => { e.stopPropagation(); setDetail(row) }}>{t('audit.details')}</Button>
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

      <DetailDialog item={detail} onClose={() => setDetail(null)} />
      <RetentionDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  )
}

function DetailDialog({ item, onClose }: { item: AuditItem | null; onClose: () => void }) {
  const { t } = useTranslation()
  const show = (v: unknown) => (v === null || v === undefined ? '∅' : typeof v === 'string' ? v : JSON.stringify(v))
  const extra = Object.entries(item?.properties ?? {})

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" data-testid="audit-detail">
        <DialogHeader>
          <DialogTitle>{item?.event ? t(eventKey(item.event), { defaultValue: item.event }) : t('audit.details')}</DialogTitle>
          <DialogDescription>{item?.description}</DialogDescription>
        </DialogHeader>
        {item && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">{t('audit.time')}</dt><dd>{formatDateTime(item.created_at)}</dd>
              <dt className="text-muted-foreground">{t('audit.user')}</dt><dd>{item.causer ? `${item.causer.name} (${item.causer.email})` : t('audit.system')}</dd>
              <dt className="text-muted-foreground">{t('audit.record')}</dt><dd>{item.subject_type ? `${t(subjectKey(item.subject_type), { defaultValue: item.subject_type })} ${item.subject_id ?? ''}` : '—'}</dd>
              <dt className="text-muted-foreground">{t('audit.address')}</dt><dd>{item.ip_address ?? '—'}</dd>
              <dt className="text-muted-foreground">{t('audit.browser')}</dt><dd>{item.browser ?? '—'}</dd>
            </dl>

            {item.changes.length > 0 && (
              <div>
                <h3 className="mb-1 font-medium">{t('audit.changes')}</h3>
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>{t('audit.field')}</TableHead><TableHead>{t('audit.before')}</TableHead><TableHead>{t('audit.after')}</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {item.changes.map((c) => (
                      <TableRow key={c.field} data-testid="audit-change">
                        <TableCell className="font-mono text-xs">{c.field}</TableCell>
                        <TableCell className="break-all text-destructive">{show(c.old)}</TableCell>
                        <TableCell className="break-all text-emerald-700 dark:text-emerald-400">{show(c.new)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {extra.length > 0 && (
              <div>
                <h3 className="mb-1 font-medium">{t('audit.context')}</h3>
                <pre className="max-h-48 overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(item.properties, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={onClose}>{t('common.close')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface RetentionSettings {
  retention: { activity_days: number; admin_days: number }
  defaults: { activity_days: number; admin_days: number }
  limits: { activity_min: number; admin_min: number; max: number }
}

function RetentionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [activity, setActivity] = useState('')
  const [admin, setAdmin] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})

  const { data } = useQuery({
    queryKey: ['audit-settings'],
    enabled: open,
    queryFn: async () => (await api.get<RetentionSettings>('/audit/settings')).data,
  })

  const save = useMutation({
    mutationFn: () => api.put('/audit/settings', { activity_days: Number(activity), admin_days: Number(admin) }),
    onSuccess: () => {
      toast.success(t('audit.retentionSaved'))
      void qc.invalidateQueries({ queryKey: ['audit-settings'] })
      onOpenChange(false)
    },
    onError: (e) => { setErrors(getFieldErrors(e)); toast.error(getErrorMessage(e, t('common.error'))) },
  })

  // Seed the inputs the first time the saved values arrive for an open dialog.
  const [seeded, setSeeded] = useState(false)
  if (open && data && !seeded) {
    setSeeded(true)
    setActivity(String(data.retention.activity_days))
    setAdmin(String(data.retention.admin_days))
  }
  if (!open && seeded) setSeeded(false)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('audit.retention')}</DialogTitle>
          <DialogDescription>{t('audit.retentionHelp')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate() }}>
          <div className="grid gap-2">
            <Label htmlFor="ret-activity">{t('audit.retentionActivity')}</Label>
            <Input id="ret-activity" type="number" min={data?.limits.activity_min} max={data?.limits.max} required aria-invalid={!!errors.activity_days || !!errors.activityDays} value={activity} onChange={(e) => setActivity(e.target.value)} />
            <FieldError message={errors.activityDays} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ret-admin">{t('audit.retentionAdmin')}</Label>
            <Input id="ret-admin" type="number" min={data?.limits.admin_min} max={data?.limits.max} required aria-invalid={!!errors.adminDays} value={admin} onChange={(e) => setAdmin(e.target.value)} />
            <FieldError message={errors.adminDays} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={save.isPending || !activity || !admin}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
