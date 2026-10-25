import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { useCan } from '@/store/auth'
import { getErrorMessage } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import type { ReferenceRow } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { MoreHorizontal, Plus, Pencil, Trash2, Database } from 'lucide-react'

/** Field descriptor for one reference table's form + columns. */
type FieldDef = {
  key: string            // API payload key (camelCase)
  column: string         // row attribute (snake_case from API)
  labelKey: string
  type?: 'text' | 'textarea' | 'select'
  options?: { value: string; labelKey: string }[]
  required?: boolean
}

/**
 * hasActive: the table has an is_active column (categories do not).
 * createCapability / manageCapability: who may add rows, and who may edit and delete them (see config/permissions.php).
 * deleteBodyKey: vessels are soft-deleted, categories deleted for good.
 */
const TABLES: Record<string, { titleKey: string; fields: FieldDef[]; hasActive: boolean; createCapability: string; manageCapability: string; deleteBodyKey: string }> = {
  'vessels': {
    titleKey: 'reference.vessels',
    hasActive: true,
    createCapability: 'vessels.create',
    manageCapability: 'vessels.manage',
    deleteBodyKey: 'common.confirmDeleteBody',
    fields: [
      { key: 'name', column: 'name', labelKey: 'common.name', required: true },
      { key: 'flag', column: 'flag', labelKey: 'reference.flag' },
      { key: 'grt', column: 'grt', labelKey: 'reference.grt' },
    ],
  },
  'invoice-line-categories': {
    titleKey: 'reference.invoiceLineCategories',
    hasActive: false,
    createCapability: 'categories.manage',
    manageCapability: 'categories.manage',
    deleteBodyKey: 'reference.confirmDeleteCategoryBody',
    fields: [
      { key: 'name', column: 'name', labelKey: 'common.name', required: true },
    ],
  },
}

export default function ReferencePage() {
  const { t } = useTranslation()
  const { table = '' } = useParams()
  const qc = useQueryClient()
  const config = TABLES[table]
  // useCan('') is false: hooks stay unconditional even for an unknown table.
  const canAdd = useCan(config?.createCapability ?? '')
  const canManage = useCan(config?.manageCapability ?? '')
  const columns = (config?.fields.length ?? 0) + (config?.hasActive ? 2 : 1)
  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ReferenceRow | null>(null)
  const [form, setForm] = useState<Record<string, string | boolean>>({})
  const [deleteTarget, setDeleteTarget] = useState<ReferenceRow | null>(null)
  const dirty = useDirty(dialogOpen, form)

  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: [table, { search }],
    enabled: !!config,
    queryFn: async () => (await api.get<{ data: ReferenceRow[] }>(`/${table}`, {
      params: { search: search || undefined },
    })).data.data,
  })

  const emptyForm = useMemo(() => {
    const f: Record<string, string | boolean> = config?.hasActive ? { isActive: true } : {}
    config?.fields.forEach((field) => { f[field.key] = '' })
    return f
  }, [config])

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: [table] })
    // A vessel rename is copied onto its port calls' vessel_name.
    void qc.invalidateQueries({ queryKey: ['port-calls'] })
  }

  const save = useMutation({
    mutationFn: () => editing
      ? api.put(`/${table}/${editing.id}`, form)
      : api.post(`/${table}`, form),
    onSuccess: () => { toast.success(t('common.saved')); setDialogOpen(false); invalidate() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const destroy = useMutation({
    mutationFn: (row: ReferenceRow) => api.delete(`/${table}/${row.id}`),
    onSuccess: () => { toast.success(t('common.deleted')); setDeleteTarget(null); invalidate() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  if (!config) return <p className="text-muted-foreground">{t('reference.unknownTable')}</p>

  const openCreate = () => { setEditing(null); setForm(emptyForm); setDialogOpen(true) }
  const openEdit = (row: ReferenceRow) => {
    setEditing(row)
    const f: Record<string, string | boolean> = config.hasActive ? { isActive: row.is_active } : {}
    config.fields.forEach((field) => { f[field.key] = (row[field.column] as string | null) ?? '' })
    setForm(f)
    setDialogOpen(true)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t(config.titleKey)}</h1>
          <p className="text-sm text-muted-foreground">{t('common.total', { count: rows.length })}</p>
        </div>
        {canAdd && (
          <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('common.add')}</Button>
        )}
      </div>

      <Input className="max-w-xs" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {config.fields.map((f) => <TableHead key={f.key}>{t(f.labelKey)}</TableHead>)}
              {config.hasActive && <TableHead>{t('common.status')}</TableHead>}
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={columns} className="py-4"><Skeleton className="h-6 w-full" /></TableCell>
                </TableRow>
              ))
            )}
            {isError && !isLoading && (
              <TableRow><TableCell colSpan={columns}><QueryError onRetry={() => void refetch()} /></TableCell></TableRow>
            )}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns} className="h-48">
                  <EmptyState icon={<Database />} title={t('common.noData')} description={t('reference.noRows')} />
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id}>
                {config.fields.map((f) => (
                  <TableCell key={f.key} className={f.key === config.fields[0].key ? 'font-medium' : ''}>
                    {f.type === 'select' && f.options
                      ? t(f.options.find((o) => o.value === row[f.column])?.labelKey ?? '', { defaultValue: String(row[f.column] ?? '—') })
                      : String(row[f.column] ?? '—')}
                  </TableCell>
                ))}
                {config.hasActive && (
                  <TableCell>
                    <Badge variant={row.is_active ? 'secondary' : 'outline'}>
                      {row.is_active ? t('common.active') : t('common.inactive')}
                    </Badge>
                  </TableCell>
                )}
                <TableCell>
                  {canManage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8"><MoreHorizontal className="size-4" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEdit(row)}>
                          <Pencil className="mr-2 size-4" /> {t('common.edit')}
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteTarget(row)}>
                          <Trash2 className="mr-2 size-4" /> {t('common.delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? t('common.edit') : t('common.add')} — {t(config.titleKey)}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            {config.fields.map((f) => (
              <div key={f.key} className="grid gap-2">
                <Label>{t(f.labelKey)}{f.required ? ' *' : ''}</Label>
                {f.type === 'select' && f.options ? (
                  <Select value={(form[f.key] as string) || undefined} onValueChange={(v) => setForm((prev) => ({ ...prev, [f.key]: v }))}>
                    <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>
                      {f.options.map((o) => <SelectItem key={o.value} value={o.value}>{t(o.labelKey)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : f.type === 'textarea' ? (
                  <Textarea rows={4} value={(form[f.key] as string) ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))} />
                ) : (
                  <Input required={f.required} value={(form[f.key] as string) ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))} />
                )}
              </div>
            ))}
            {config.hasActive && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.isActive === true} onCheckedChange={(v) => setForm((prev) => ({ ...prev, isActive: v === true }))} />
                {t('common.active')}
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t(config.deleteBodyKey)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && destroy.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
