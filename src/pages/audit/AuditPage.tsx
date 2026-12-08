/**
 * ============================================================================
 * @file AuditPage.tsx
 * @description Halaman jejak audit (read-only, khusus Administrator) dengan dua
 *              cakupan terpisah: `activity` (login, perubahan data, ekspor) dan
 *              `admin` (manajemen pengguna, peran, izin). Mendukung filter multi-kriteria,
 *              ekspor asinkron CSV/PDF, detail perubahan nilai sebelum/sesudah,
 *              serta pengaturan masa retensi log.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. State & Query: Mengelola cakupan (`scope`), filter (`user`, `module`, `event`,
 *    rentang tanggal, `search` debounced), serta paginasi server.
 * 2. Pengambilan & Ekspor Data: Memuat log via `GET /audit/logs` dan daftar event
 *    via `GET /audit/events`, serta polling job ekspor `POST /audit/exports`.
 * 3. Render UI: Menampilkan `<ResponsiveTable>` untuk daftar log, `DetailDialog`
 *    (termasuk `<ResponsiveTable>` untuk perubahan field), dan `RetentionDialog`.
 * ============================================================================
 */

import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight, Download, Eye, Search, Settings2, X } from 'lucide-react'
import { api } from '@/api/client'
import { eventKey, subjectKey } from '@/lib/audit'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import type { AgencyUser, AuditChange, AuditExportStatus, AuditItem, Paginated } from '@/types'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchableSelect, type OptionsPage } from '@/components/ui/searchable-select'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

type Scope = 'activity' | 'admin'
const ANY = 'any'
const PAGE_SIZE = 25

const moduleVariant: Record<AuditItem['module'], 'outline' | 'secondary' | 'default'> = {
  auth: 'secondary',
  data: 'outline',
  export: 'outline',
  admin: 'default',
}

interface Filters {
  user: string
  module: string
  event: string
  from: string
  to: string
  search: string
}

const NO_FILTERS: Filters = { user: '', module: ANY, event: ANY, from: '', to: '', search: '' }

const userLookup = {
  queryKey: ['lookup', 'users'] as const,
  loadOptions: async ({ search, page }: { search: string; page: number }): Promise<OptionsPage> => {
    const { data } = await api.get<Paginated<AgencyUser>>('/users', {
      params: { search: search || undefined, page, perPage: 20 },
    })
    return {
      options: data.data.map((u) => ({
        value: String(u.id),
        label: u.name,
        description: u.email,
      })),
      hasMore: data.current_page < data.last_page,
    }
  },
}

interface RetentionSettings {
  retention: { activity_days: number; admin_days: number }
  defaults: { activity_days: number; admin_days: number }
  limits: { activity_min: number; admin_min: number; max: number }
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman jejak audit sistem dengan dua cakupan (`activity` dan `admin`), filter, dan ekspor.
 */
export default function AuditPage() {
  // --- A. State & Parameter Query ---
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

  // --- B. Pengambilan Data & Handler Ekspor ---
  // [Tahap 1] Muat daftar log audit dan daftar jenis event sesuai scope aktif
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['audit-logs', params],
    queryFn: async () => (await api.get<Paginated<AuditItem>>('/audit/logs', { params })).data,
    placeholderData: keepPreviousData,
  })

  const { data: events = [] } = useQuery({
    queryKey: ['audit-events', scope],
    queryFn: async () =>
      (await api.get<{ data: string[] }>('/audit/events', { params: { scope } })).data.data,
  })

  const change = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }))
    setPage(1)
  }

  const changeScope = (next: string) => {
    setScope(next as Scope)
    setFilters(NO_FILTERS)
    setPage(1)
  }

  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)

  // [Tahap 2] Jalankan ekspor CSV/PDF dan polling hingga status `ready`
  const runExport = async (format: 'csv' | 'pdf') => {
    setExporting(format)
    try {
      const { user, module, event, from, to, search: text } = params
      let status = (
        await api.post<AuditExportStatus>('/audit/exports', {
          format,
          scope,
          user,
          module,
          event,
          from,
          to,
          search: text,
        })
      ).data
      // Ekspor kecil selesai langsung; ekspor besar dibangun oleh queue worker.
      for (let tries = 0; status.status === 'queued' && tries < 80; tries++) {
        await new Promise((r) => setTimeout(r, 1500))
        status = (await api.get<AuditExportStatus>(`/audit/exports/${status.id}`)).data
      }
      if (status.status !== 'ready') throw new Error(status.error ?? t('audit.exportFailed'))

      const file = await api.get<Blob>(`/audit/exports/${status.id}/download`, {
        responseType: 'blob',
      })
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
      toast.error(
        e instanceof Error && !('response' in e)
          ? e.message
          : getErrorMessage(e, t('audit.exportFailed')),
      )
    } finally {
      setExporting(null)
    }
  }

  const rows = data?.data ?? []

  // [Tahap 3] Susun kolom & aksi untuk ResponsiveTable
  const columns: TableColumn<AuditItem>[] = [
    {
      key: 'time',
      header: t('audit.time'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.created_at)}
        </span>
      ),
    },
    {
      key: 'module',
      header: t('audit.module'),
      render: (row) => (
        <Badge variant={moduleVariant[row.module]}>{t(`audit.modules.${row.module}`)}</Badge>
      ),
    },
    {
      key: 'event',
      header: t('audit.event'),
      render: (row) => (
        <div className="min-w-0">
          <div className="font-medium">
            {row.event ? t(eventKey(row.event), { defaultValue: row.event }) : '—'}
          </div>
          <div className="max-w-md truncate text-xs text-muted-foreground">{row.description}</div>
        </div>
      ),
      title: (row) => row.description,
    },
    {
      key: 'user',
      header: t('audit.user'),
      render: (row) =>
        row.causer ? (
          <div>
            <div className="font-medium">{row.causer.name}</div>
            <div className="text-xs text-muted-foreground">{row.causer.email}</div>
          </div>
        ) : (
          <span className="text-muted-foreground">{t('audit.system')}</span>
        ),
    },
    {
      key: 'address',
      header: t('audit.address'),
      className: 'whitespace-nowrap',
      render: (row) => <span className="font-mono text-xs">{row.ip_address ?? '—'}</span>,
    },
    {
      key: 'browser',
      header: t('audit.browser'),
      className: 'whitespace-nowrap',
      render: (row) => row.browser ?? '—',
    },
  ]

  const actions: RowAction<AuditItem>[] = [
    {
      key: 'details',
      label: t('audit.details'),
      icon: Eye,
      onClick: setDetail,
    },
  ]

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-5">
      {/* Header Halaman & Tombol Aksi Pill */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('audit.title')}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{t('audit.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-full px-4 gap-1.5"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 className="size-4" />
            {t('audit.retention')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-9 rounded-full px-4 gap-1.5"
                disabled={exporting !== null}
              >
                <Download className="size-4" />
                {exporting ? t('audit.exporting') : t('audit.export')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void runExport('csv')}>CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void runExport('pdf')}>PDF</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Switcher Cakupan Log (Activity vs Administration) */}
      <Tabs value={scope} onValueChange={changeScope}>
        <TabsList className="rounded-full">
          <TabsTrigger value="activity" className="rounded-full">
            {t('audit.scopeActivity')}
          </TabsTrigger>
          <TabsTrigger value="admin" className="rounded-full">
            {t('audit.scopeAdmin')}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Bar Filter Multi-Kriteria */}
      <div
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs"
        role="search"
        aria-label={t('audit.filters')}
      >
        <div className="grid w-full sm:w-56 gap-1.5">
          <Label className="text-xs">{t('audit.user')}</Label>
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
          <div className="grid w-full sm:w-36 gap-1.5">
            <Label className="text-xs">{t('audit.module')}</Label>
            <Select value={filters.module} onValueChange={(v) => change({ module: v })}>
              <SelectTrigger aria-label={t('audit.module')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{t('audit.anyModule')}</SelectItem>
                {['auth', 'data', 'export'].map((m) => (
                  <SelectItem key={m} value={m}>
                    {t(`audit.modules.${m}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="grid w-full sm:w-48 gap-1.5">
          <Label className="text-xs">{t('audit.event')}</Label>
          <Select value={filters.event} onValueChange={(v) => change({ event: v })}>
            <SelectTrigger aria-label={t('audit.event')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>{t('audit.anyEvent')}</SelectItem>
              {events.map((e) => (
                <SelectItem key={e} value={e}>
                  {t(eventKey(e), { defaultValue: e })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="audit-from" className="text-xs">
            {t('audit.from')}
          </Label>
          <Input
            id="audit-from"
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => change({ from: e.target.value })}
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="audit-to" className="text-xs">
            {t('audit.to')}
          </Label>
          <Input
            id="audit-to"
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => change({ to: e.target.value })}
          />
        </div>

        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor="audit-search" className="text-xs">
            {t('common.search')}
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              id="audit-search"
              className="pl-9 rounded-full"
              placeholder={t('audit.searchHint')}
              value={filters.search}
              onChange={(e) => change({ search: e.target.value })}
            />
          </div>
        </div>

        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full gap-1"
            onClick={() => {
              setFilters(NO_FILTERS)
              setPage(1)
            }}
          >
            <X className="size-4" />
            {t('audit.clear')}
          </Button>
        )}
      </div>

      {data && (
        <p className="text-sm text-muted-foreground tabular-nums">
          {t('common.total', { count: data.total })}
        </p>
      )}

      {/* Tabel Data Responsif */}
      <ResponsiveTable<AuditItem>
        rows={rows}
        rowKey={(row) => row.id}
        columns={columns}
        actions={actions}
        onRowClick={setDetail}
        rowTestId={() => 'audit-row'}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        emptyText={t('audit.none')}
      />

      {/* Paginasi */}
      {data && data.last_page > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {t('common.pageOf', { page: data.current_page, last: data.last_page })}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full gap-1"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft className="size-4" />
            {t('common.previous')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full gap-1"
            disabled={page >= data.last_page}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('common.next')}
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}

      <DetailDialog item={detail} onClose={() => setDetail(null)} />
      <RetentionDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  )
}

// ============================================================================
// 3. KOMPONEN DIALOG DETAIL & RETENSI (SUB-COMPONENTS)
// ============================================================================

/**
 * Dialog detail satu entri audit lengkap dengan perubahan nilai sebelum/sesudah dan konteks JSON.
 */
function DetailDialog({ item, onClose }: { item: AuditItem | null; onClose: () => void }) {
  const { t } = useTranslation()
  const show = (v: unknown) =>
    v === null || v === undefined ? '∅' : typeof v === 'string' ? v : JSON.stringify(v)
  const extra = Object.entries(item?.properties ?? {})

  const changeColumns: TableColumn<AuditChange>[] = [
    {
      key: 'field',
      header: t('audit.field'),
      render: (c) => <span className="font-mono text-xs font-medium">{c.field}</span>,
    },
    {
      key: 'old',
      header: t('audit.before'),
      render: (c) => <span className="break-all text-destructive">{show(c.old)}</span>,
    },
    {
      key: 'new',
      header: t('audit.after'),
      render: (c) => <span className="break-all text-success">{show(c.new)}</span>,
    },
  ]

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[90svh] overflow-y-auto sm:max-w-2xl"
        data-testid="audit-detail"
      >
        <DialogHeader>
          <DialogTitle>
            {item?.event ? t(eventKey(item.event), { defaultValue: item.event }) : t('audit.details')}
          </DialogTitle>
          <DialogDescription>{item?.description}</DialogDescription>
        </DialogHeader>
        {item && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 rounded-xl border border-border bg-muted/30 p-3.5">
              <dt className="text-muted-foreground">{t('audit.time')}</dt>
              <dd className="font-mono text-xs tabular-nums">{formatDateTime(item.created_at)}</dd>
              <dt className="text-muted-foreground">{t('audit.user')}</dt>
              <dd>
                {item.causer
                  ? `${item.causer.name} (${item.causer.email})`
                  : t('audit.system')}
              </dd>
              <dt className="text-muted-foreground">{t('audit.record')}</dt>
              <dd>
                {item.subject_type
                  ? `${t(subjectKey(item.subject_type), { defaultValue: item.subject_type })} ${item.subject_id ?? ''}`
                  : '—'}
              </dd>
              <dt className="text-muted-foreground">{t('audit.address')}</dt>
              <dd className="font-mono text-xs">{item.ip_address ?? '—'}</dd>
              <dt className="text-muted-foreground">{t('audit.browser')}</dt>
              <dd>{item.browser ?? '—'}</dd>
            </dl>

            {item.changes.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="font-semibold">{t('audit.changes')}</h3>
                <ResponsiveTable<AuditChange>
                  rows={item.changes}
                  rowKey={(c) => c.field}
                  columns={changeColumns}
                  rowTestId={() => 'audit-change'}
                />
              </div>
            )}

            {extra.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="font-semibold">{t('audit.context')}</h3>
                <pre className="max-h-48 overflow-auto rounded-xl border border-border bg-muted p-3 text-xs">
                  {JSON.stringify(item.properties, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" className="rounded-full" onClick={onClose}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Dialog pengaturan lama penyimpanan (retensi) log aktivitas dan administrasi.
 */
function RetentionDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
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
    mutationFn: () =>
      api.put('/audit/settings', { activity_days: Number(activity), admin_days: Number(admin) }),
    onSuccess: () => {
      toast.success(t('audit.retentionSaved'))
      void qc.invalidateQueries({ queryKey: ['audit-settings'] })
      onOpenChange(false)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  // Isi nilai input saat data pengaturan retensi pertama kali diterima untuk dialog terbuka.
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
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setErrors({})
            save.mutate()
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="ret-activity">{t('audit.retentionActivity')}</Label>
            <Input
              id="ret-activity"
              type="number"
              min={data?.limits.activity_min}
              max={data?.limits.max}
              required
              aria-invalid={!!errors.activity_days || !!errors.activityDays}
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
            />
            <FieldError message={errors.activityDays} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ret-admin">{t('audit.retentionAdmin')}</Label>
            <Input
              id="ret-admin"
              type="number"
              min={data?.limits.admin_min}
              max={data?.limits.max}
              required
              aria-invalid={!!errors.adminDays}
              value={admin}
              onChange={(e) => setAdmin(e.target.value)}
            />
            <FieldError message={errors.adminDays} />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              className="rounded-full"
              disabled={save.isPending || !activity || !admin}
            >
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
