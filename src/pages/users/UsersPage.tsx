import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Download, KeyRound, Laptop, MoreHorizontal, Pencil,
  Plus, Upload, UserCheck, UserCog, UserX, Users,
} from 'lucide-react'
import { api } from '@/api/client'
import { downloadFile } from '@/lib/download'
import { getErrorMessage } from '@/lib/errors'
import { ROLES, roleLabelKey } from '@/lib/roles'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useAuthStore } from '@/store/auth'
import type { AgencyUser, BatchAction, Paginated } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { QueryError } from '@/components/ui/query-error'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import BatchDialog, { type BatchSelection } from './BatchDialog'
import ImportDialog from './ImportDialog'
import UserFormDialog from './UserFormDialog'
import UserSessionsDialog from './UserSessionsDialog'

const ANY = 'any'
const PAGE_SIZE = 25

type SortKey = 'name' | 'role' | 'last_login_at' | 'is_active'

/**
 * Operator accounts: filter, sort, page; check rows (or "all N matching") and act on many at once; import from a sheet,
 * export the filtered list; see and end a user's sessions. Every bulk path shows the real impact before it runs.
 */
export default function UsersPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const me = useAuthStore((s) => s.user)

  const [search, setSearch] = useState('')
  const [role, setRole] = useState(ANY)
  const [status, setStatus] = useState(ANY)
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'name', dir: 'asc' })
  const [page, setPage] = useState(1)

  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [allMatching, setAllMatching] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AgencyUser | null>(null)
  const [sessionsFor, setSessionsFor] = useState<AgencyUser | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [batchAction, setBatchAction] = useState<BatchAction | null>(null)
  const [batchIds, setBatchIds] = useState<number[] | null>(null) // a one-row action overrides the checked rows

  const debounced = useDebouncedValue(search, 300)
  const filters: Record<string, string> = {
    ...(debounced ? { search: debounced } : {}),
    ...(role !== ANY ? { role } : {}),
    ...(status !== ANY ? { status } : {}),
  }

  // isPlaceholderData: the rows on screen belong to the PREVIOUS filter until the new answer arrives. They are dimmed and
  // cannot be checked, so a selection never ends up naming accounts the person is no longer looking at.
  const { data, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: ['users', filters, sort, page],
    queryFn: async () => (await api.get<Paginated<AgencyUser>>('/users', {
      params: { ...filters, sort: sort.key, dir: sort.dir, page, perPage: PAGE_SIZE },
    })).data,
    placeholderData: keepPreviousData,
  })

  // Also stale during the typing debounce: the search box already says one thing while the rows still show another.
  const stale = isPlaceholderData || search !== debounced

  const rows = data?.data ?? []
  const total = data?.total ?? 0
  const pageAllChecked = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const pageSomeChecked = rows.some((r) => selected.has(r.id))
  const selectedCount = allMatching ? total : selected.size

  const clearSelection = () => { setSelected(new Set()); setAllMatching(false) }
  // A different filter is a different set of rows: whatever was checked no longer means what the person thinks.
  const refilter = (apply: () => void) => { apply(); setPage(1); clearSelection() }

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
    setSelected((prev) => { const next = new Set(prev); if (checked) next.add(id); else next.delete(id); return next })
  }
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))
  const sortIcon = (column: SortKey) =>
    sort.key !== column ? <ArrowUpDown className="size-3.5 opacity-40" aria-hidden /> : sort.dir === 'asc' ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />

  const selection: BatchSelection = batchIds
    ? { ids: batchIds }
    : allMatching ? { selection: { all: true, filters } } : { ids: [...selected] }
  const batchCount = batchIds ? batchIds.length : selectedCount

  const startBatch = (action: BatchAction, ids: number[] | null = null) => { setBatchIds(ids); setBatchAction(action) }
  const finishBatch = () => { void qc.invalidateQueries({ queryKey: ['users'] }); clearSelection() }

  const exportList = async (format: 'csv' | 'xlsx') => {
    try {
      await downloadFile('/users/export', `users.${format}`, { ...filters, sort: sort.key, dir: sort.dir, format })
    } catch (e) {
      toast.error(getErrorMessage(e, t('users.exportFailed')))
    }
  }

  const openCreate = () => { setEditing(null); setFormOpen(true) }
  const openEdit = (u: AgencyUser) => { setEditing(u); setFormOpen(true) }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('users.title')}</h1>
          {data && <p className="text-sm text-muted-foreground">{t('common.total', { count: total })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline"><Download className="mr-2 size-4" /> {t('users.export')}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void exportList('csv')}>CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportList('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" onClick={() => setImportOpen(true)}><Upload className="mr-2 size-4" /> {t('users.import.open')}</Button>
          <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('users.addUser')}</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input className="max-w-xs" placeholder={t('common.search')} aria-label={t('common.search')} value={search} onChange={(e) => refilter(() => setSearch(e.target.value))} />
        <Select value={role} onValueChange={(v) => refilter(() => setRole(v))}>
          <SelectTrigger className="w-44" aria-label={t('users.role')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('users.allRoles')}</SelectItem>
            {ROLES.map((r) => <SelectItem key={r} value={r}>{t(roleLabelKey[r])}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => refilter(() => setStatus(v))}>
          <SelectTrigger className="w-40" aria-label={t('common.status')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t('users.anyStatus')}</SelectItem>
            <SelectItem value="active">{t('common.active')}</SelectItem>
            <SelectItem value="inactive">{t('common.inactive')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {(selectedCount > 0) && (
        <div role="region" aria-label={t('users.batch.bar')} data-testid="batch-bar" className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/50 px-3 py-2 text-sm">
          <span className="font-medium">{t('users.batch.selected', { count: selectedCount })}</span>
          {pageAllChecked && !allMatching && total > rows.length && (
            <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setAllMatching(true)}>
              {t('users.batch.selectAllMatching', { count: total })}
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm">{t('users.batch.actions')} <ChevronDown className="ml-1 size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => startBatch('activate')}><UserCheck className="mr-2 size-4" /> {t('users.batch.activate.menu')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => startBatch('deactivate')}><UserX className="mr-2 size-4" /> {t('users.batch.deactivate.menu')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => startBatch('set_role')}><UserCog className="mr-2 size-4" /> {t('users.batch.set_role.menu')}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => startBatch('reset_password')}><KeyRound className="mr-2 size-4" /> {t('users.batch.reset_password.menu')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="ghost" size="sm" onClick={clearSelection}>{t('users.batch.clear')}</Button>
          </div>
        </div>
      )}

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  disabled={stale}
                  aria-label={t('users.batch.selectPage')}
                  checked={pageAllChecked ? true : pageSomeChecked ? 'indeterminate' : false}
                  onCheckedChange={(v) => togglePage(v === true)}
                />
              </TableHead>
              <TableHead aria-sort={sort.key === 'name' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => sortBy('name')}>{t('common.name')} {sortIcon('name')}</button>
              </TableHead>
              <TableHead aria-sort={sort.key === 'role' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => sortBy('role')}>{t('users.role')} {sortIcon('role')}</button>
              </TableHead>
              <TableHead aria-sort={sort.key === 'last_login_at' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => sortBy('last_login_at')}>{t('users.lastLogin')} {sortIcon('last_login_at')}</button>
              </TableHead>
              <TableHead aria-sort={sort.key === 'is_active' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => sortBy('is_active')}>{t('common.status')} {sortIcon('is_active')}</button>
              </TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody aria-busy={stale} className={stale ? 'opacity-60' : undefined}>
            {isLoading && Array.from({ length: 3 }).map((_, i) => (
              <TableRow key={i}><TableCell colSpan={6} className="py-4"><Skeleton className="h-6 w-full" /></TableCell></TableRow>
            ))}
            {isError && !isLoading && <TableRow><TableCell colSpan={6}><QueryError onRetry={() => void refetch()} /></TableCell></TableRow>}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow><TableCell colSpan={6} className="h-48">
                <EmptyState icon={<Users />} title={t('common.noData')} description={t('users.noUsers')} />
              </TableCell></TableRow>
            )}
            {rows.map((u) => (
              <TableRow key={u.id} data-testid="user-row" data-state={selected.has(u.id) || allMatching ? 'selected' : undefined}>
                <TableCell>
                  <Checkbox
                    disabled={stale}
                    aria-label={t('users.batch.selectRow', { name: u.name })}
                    checked={allMatching || selected.has(u.id)}
                    onCheckedChange={(v) => toggleRow(u.id, v === true)}
                  />
                </TableCell>
                <TableCell>
                  <div className="font-medium">{u.name}</div>
                  <div className="text-xs text-muted-foreground">{u.email}</div>
                </TableCell>
                <TableCell><Badge variant="outline">{t(roleLabelKey[u.role] ?? u.role)}</Badge></TableCell>
                <TableCell>{u.last_login_at ? new Date(u.last_login_at).toLocaleString() : '—'}</TableCell>
                <TableCell className="space-x-1">
                  <Badge variant={u.is_active ? 'secondary' : 'outline'}>{u.is_active ? t('common.active') : t('common.inactive')}</Badge>
                  {u.must_change_password && <Badge variant="outline" title={t('users.temporaryHelp')}>{t('users.temporary')}</Badge>}
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-8" aria-label={t('common.actions')}><MoreHorizontal className="size-4" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEdit(u)}><Pencil className="mr-2 size-4" /> {t('common.edit')}</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setSessionsFor(u)}><Laptop className="mr-2 size-4" /> {t('sessions.menu')}</DropdownMenuItem>
                      {u.id !== Number(me?.userId) && (
                        <DropdownMenuItem onClick={() => startBatch('reset_password', [u.id])}><KeyRound className="mr-2 size-4" /> {t('users.batch.reset_password.menu')}</DropdownMenuItem>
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

      <UserFormDialog open={formOpen} onOpenChange={setFormOpen} editing={editing} />
      <UserSessionsDialog user={sessionsFor} onClose={() => setSessionsFor(null)} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={() => void qc.invalidateQueries({ queryKey: ['users'] })} />
      <BatchDialog
        action={batchAction}
        selection={selection}
        count={batchCount}
        onClose={() => { setBatchAction(null); setBatchIds(null) }}
        onDone={finishBatch}
      />
    </div>
  )
}
