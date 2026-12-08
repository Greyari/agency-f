/**
 * ============================================================================
 * @file UsersPage.tsx
 * @description Halaman manajemen akun pengguna (khusus Administrator):
 *              pencarian, filter peran/status, pengurutan kolom, seleksi baris
 *              (halaman atau seluruh hasil cocok) untuk aksi massal (`BatchDialog`),
 *              impor spreadsheet (`ImportDialog`), ekspor CSV/XLSX, serta inspeksi
 *              sesi aktif pengguna (`UserSessionsDialog`).
 *
 * ALUR KERJA (CODE FLOW):
 * 1. State & Query: Menyinkronkan filter (`search` debounced, `role`, `status`),
 *    `sort`, `page`, dan status seleksi (`selected`, `allMatching`).
 * 2. Pengambilan Data: Memuat akun terpaginasi via `GET /users` dan menandai
 *    baris `stale` (selama placeholderData atau debounce) agar pilihan tidak meleset.
 * 3. Aksi Baris & Massal: Menyediakan `<ResponsiveTable>` dengan kolom seleksi,
 *    header urut, dan aksi ikon + tooltip (desktop) / menu 3 titik (mobile).
 * ============================================================================
 */

import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  KeyRound,
  Laptop,
  Pencil,
  Plus,
  Search,
  Upload,
  UserCheck,
  UserCog,
  UserX,
} from 'lucide-react'
import { api } from '@/api/client'
import { downloadFile } from '@/lib/download'
import { getErrorMessage } from '@/lib/errors'
import { ROLES, roleLabelKey } from '@/lib/roles'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useAuthStore } from '@/store/auth'
import type { AgencyUser, BatchAction, Paginated } from '@/types'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import BatchDialog, { type BatchSelection } from './BatchDialog'
import ImportDialog from './ImportDialog'
import UserFormDialog from './UserFormDialog'
import UserSessionsDialog from './UserSessionsDialog'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

const ANY = 'any'
const PAGE_SIZE = 25

type SortKey = 'name' | 'role' | 'last_login_at' | 'is_active'

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Manajemen akun operator: filter, urutkan, seleksi batch, impor/ekspor, dan manajemen sesi.
 */
export default function UsersPage() {
  // --- A. State, Filter & Seleksi ---
  const { t } = useTranslation()
  const qc = useQueryClient()
  const me = useAuthStore((s) => s.user)

  const [search, setSearch] = useState('')
  const [role, setRole] = useState(ANY)
  const [status, setStatus] = useState(ANY)
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'name',
    dir: 'asc',
  })
  const [page, setPage] = useState(1)

  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [allMatching, setAllMatching] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AgencyUser | null>(null)
  const [sessionsFor, setSessionsFor] = useState<AgencyUser | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [batchAction, setBatchAction] = useState<BatchAction | null>(null)
  // Aksi pada satu baris menimpa daftar checkbox yang sedang dipilih.
  const [batchIds, setBatchIds] = useState<number[] | null>(null)

  const debounced = useDebouncedValue(search, 300)
  const filters: Record<string, string> = {
    ...(debounced ? { search: debounced } : {}),
    ...(role !== ANY ? { role } : {}),
    ...(status !== ANY ? { status } : {}),
  }

  // --- B. Query Data & Handler Interaksi ---
  // [Tahap 1] Muat daftar pengguna; selama `isPlaceholderData`, baris diredupkan & checkbox dikunci.
  const { data, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: ['users', filters, sort, page],
    queryFn: async () =>
      (
        await api.get<Paginated<AgencyUser>>('/users', {
          params: { ...filters, sort: sort.key, dir: sort.dir, page, perPage: PAGE_SIZE },
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  // Juga dianggap stale saat jeda debounce ketikan agar pilihan tidak tertuju ke daftar lama.
  const stale = isPlaceholderData || search !== debounced

  const rows = data?.data ?? []
  const total = data?.total ?? 0
  const pageAllChecked = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const pageSomeChecked = rows.some((r) => selected.has(r.id))
  const selectedCount = allMatching ? total : selected.size

  const clearSelection = () => {
    setSelected(new Set())
    setAllMatching(false)
  }

  // Perubahan filter menghasilkan himpunan baru sehingga seleksi lama wajib direset.
  const refilter = (apply: () => void) => {
    apply()
    setPage(1)
    clearSelection()
  }

  const togglePage = (checked: boolean) => {
    setAllMatching(false)
    setSelected((prev) => {
      const next = new Set(prev)
      rows.forEach((r) => (checked ? next.add(r.id) : next.delete(r.id)))
      return next
    })
  }

  const toggleRow = (id: number, checked: boolean) => {
    setAllMatching(false)
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const sortBy = (key: SortKey) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))

  const sortIcon = (column: SortKey) =>
    sort.key !== column ? (
      <ArrowUpDown className="size-3.5 opacity-40" aria-hidden />
    ) : sort.dir === 'asc' ? (
      <ArrowUp className="size-3.5" aria-hidden />
    ) : (
      <ArrowDown className="size-3.5" aria-hidden />
    )

  const selection: BatchSelection = batchIds
    ? { ids: batchIds }
    : allMatching
      ? { selection: { all: true, filters } }
      : { ids: [...selected] }
  const batchCount = batchIds ? batchIds.length : selectedCount

  // [Tahap 2] Handler aksi batch, ekspor & dialog edit/buat
  const startBatch = (action: BatchAction, ids: number[] | null = null) => {
    setBatchIds(ids)
    setBatchAction(action)
  }

  const finishBatch = () => {
    void qc.invalidateQueries({ queryKey: ['users'] })
    clearSelection()
  }

  const exportList = async (format: 'csv' | 'xlsx') => {
    try {
      await downloadFile('/users/export', `users.${format}`, {
        ...filters,
        sort: sort.key,
        dir: sort.dir,
        format,
      })
    } catch (e) {
      toast.error(getErrorMessage(e, t('users.exportFailed')))
    }
  }

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = (u: AgencyUser) => {
    setEditing(u)
    setFormOpen(true)
  }

  // [Tahap 3] Susun definisi kolom & aksi baris untuk ResponsiveTable
  const columns: TableColumn<AgencyUser>[] = [
    {
      key: 'select',
      header: t('users.batch.selectPage'),
      className: 'w-10',
      headerNode: (
        <Checkbox
          disabled={stale}
          aria-label={t('users.batch.selectPage')}
          checked={pageAllChecked ? true : pageSomeChecked ? 'indeterminate' : false}
          onCheckedChange={(v) => togglePage(v === true)}
        />
      ),
      render: (u) => (
        <Checkbox
          disabled={stale}
          aria-label={t('users.batch.selectRow', { name: u.name })}
          checked={allMatching || selected.has(u.id)}
          onCheckedChange={(v) => toggleRow(u.id, v === true)}
        />
      ),
    },
    {
      key: 'name',
      header: t('common.name'),
      headerNode: (
        <button
          type="button"
          className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider"
          onClick={() => sortBy('name')}
        >
          {t('common.name')} {sortIcon('name')}
        </button>
      ),
      render: (u) => (
        <div>
          <div className="font-medium">{u.name}</div>
          <div className="text-xs text-muted-foreground">{u.email}</div>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('users.role'),
      headerNode: (
        <button
          type="button"
          className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider"
          onClick={() => sortBy('role')}
        >
          {t('users.role')} {sortIcon('role')}
        </button>
      ),
      render: (u) => <Badge variant="outline">{t(roleLabelKey[u.role] ?? u.role)}</Badge>,
    },
    {
      key: 'last_login_at',
      header: t('users.lastLogin'),
      headerNode: (
        <button
          type="button"
          className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider"
          onClick={() => sortBy('last_login_at')}
        >
          {t('users.lastLogin')} {sortIcon('last_login_at')}
        </button>
      ),
      render: (u) => (
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : '—'}
        </span>
      ),
    },
    {
      key: 'is_active',
      header: t('common.status'),
      headerNode: (
        <button
          type="button"
          className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider"
          onClick={() => sortBy('is_active')}
        >
          {t('common.status')} {sortIcon('is_active')}
        </button>
      ),
      render: (u) => (
        <div className="inline-flex flex-wrap items-center gap-1">
          <Badge variant={u.is_active ? 'secondary' : 'outline'}>
            {u.is_active ? t('common.active') : t('common.inactive')}
          </Badge>
          {u.must_change_password && (
            <Badge variant="outline" title={t('users.temporaryHelp')}>
              {t('users.temporary')}
            </Badge>
          )}
        </div>
      ),
    },
  ]

  const actions: RowAction<AgencyUser>[] = [
    {
      key: 'edit',
      label: t('common.edit'),
      icon: Pencil,
      onClick: openEdit,
    },
    {
      key: 'sessions',
      label: t('sessions.menu'),
      icon: Laptop,
      onClick: (u) => setSessionsFor(u),
    },
    {
      key: 'reset_password',
      label: t('users.batch.reset_password.menu'),
      icon: KeyRound,
      hidden: (u) => u.id === Number(me?.userId),
      onClick: (u) => startBatch('reset_password', [u.id]),
    },
  ]

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-5">
      {/* Header Halaman & Tombol Aksi Pill */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('users.title')}</h1>
          {data && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {t('common.total', { count: total })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-9 rounded-full px-4 gap-1.5">
                <Download className="size-4" />
                {t('users.export')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void exportList('csv')}>CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportList('xlsx')}>
                Excel (.xlsx)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-full px-4 gap-1.5"
            onClick={() => setImportOpen(true)}
          >
            <Upload className="size-4" />
            {t('users.import.open')}
          </Button>

          <Button
            size="sm"
            className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
            onClick={openCreate}
          >
            <Plus className="size-4" />
            {t('users.addUser')}
          </Button>
        </div>
      </div>

      {/* Bar Filter & Pencarian */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-9 rounded-full"
            placeholder={t('common.search')}
            aria-label={t('common.search')}
            value={search}
            onChange={(e) => refilter(() => setSearch(e.target.value))}
          />
        </div>
        <Select value={role} onValueChange={(v) => refilter(() => setRole(v))}>
          <SelectTrigger className="w-full sm:w-44 rounded-full" aria-label={t('users.role')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('users.allRoles')}</SelectItem>
            {ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {t(roleLabelKey[r])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => refilter(() => setStatus(v))}>
          <SelectTrigger className="w-full sm:w-40 rounded-full" aria-label={t('common.status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('users.anyStatus')}</SelectItem>
            <SelectItem value="active">{t('common.active')}</SelectItem>
            <SelectItem value="inactive">{t('common.inactive')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Bar Aksi Massal (Batch Action Bar) */}
      {selectedCount > 0 && (
        <div
          role="region"
          aria-label={t('users.batch.bar')}
          data-testid="batch-bar"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-primary/5 px-4 py-2.5 text-sm shadow-2xs"
        >
          <span className="font-medium tabular-nums">
            {t('users.batch.selected', { count: selectedCount })}
          </span>
          {pageAllChecked && !allMatching && total > rows.length && (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-gold-text"
              onClick={() => setAllMatching(true)}
            >
              {t('users.batch.selectAllMatching', { count: total })}
            </Button>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="rounded-full gap-1">
                  {t('users.batch.actions')}
                  <ChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => startBatch('activate')}>
                  <UserCheck className="mr-2 size-4" /> {t('users.batch.activate.menu')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => startBatch('deactivate')}>
                  <UserX className="mr-2 size-4" /> {t('users.batch.deactivate.menu')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => startBatch('set_role')}>
                  <UserCog className="mr-2 size-4" /> {t('users.batch.set_role.menu')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => startBatch('reset_password')}>
                  <KeyRound className="mr-2 size-4" /> {t('users.batch.reset_password.menu')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="ghost" size="sm" className="rounded-full" onClick={clearSelection}>
              {t('users.batch.clear')}
            </Button>
          </div>
        </div>
      )}

      {/* Tabel Data Responsif */}
      <ResponsiveTable<AgencyUser>
        rows={rows}
        rowKey={(u) => u.id}
        columns={columns}
        actions={actions}
        rowTestId={() => 'user-row'}
        rowClassName={() => (stale ? 'opacity-60' : undefined)}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        emptyText={t('users.noUsers')}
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

      {/* Dialog Pendukung */}
      <UserFormDialog open={formOpen} onOpenChange={setFormOpen} editing={editing} />
      <UserSessionsDialog user={sessionsFor} onClose={() => setSessionsFor(null)} />
      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => void qc.invalidateQueries({ queryKey: ['users'] })}
      />
      <BatchDialog
        action={batchAction}
        selection={selection}
        count={batchCount}
        onClose={() => {
          setBatchAction(null)
          setBatchIds(null)
        }}
        onDone={finishBatch}
      />
    </div>
  )
}
