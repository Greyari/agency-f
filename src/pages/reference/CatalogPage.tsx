import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { InvoiceLineCategory, ServiceItem, ServicePricingType } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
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
import { FieldError } from '@/components/ui/field-error'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { Plus, MoreHorizontal, Pencil, Trash2, Tags } from 'lucide-react'
import CatalogPricesDialog from './CatalogPricesDialog'

const PRICING_TYPES: ServicePricingType[] = ['fixed_unit', 'cost_plus_percent', 'ad_hoc']

type Form = {
  categoryId: string
  code: string
  name: string
  pricingType: ServicePricingType
  unit: string
  defaultFeePct: string
  isActive: boolean
}
const emptyForm: Form = { categoryId: '', code: '', name: '', pricingType: 'fixed_unit', unit: '', defaultFeePct: '', isActive: true }

/** What every signed-in role may read: the service catalog. Writing needs catalog.manage, the fee column costs.view. */
export default function CatalogPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const canManage = useCan('catalog.manage')
  const canSeeFee = useCan('costs.view')

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [activeOnly, setActiveOnly] = useState(false)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ServiceItem | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<ServiceItem | null>(null)
  const [pricesFor, setPricesFor] = useState<ServiceItem | null>(null)
  const dirty = useDirty(dialogOpen, form)

  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['service-items', { search: debouncedSearch, categoryId: categoryFilter, activeOnly }],
    queryFn: async () => (await api.get<{ data: ServiceItem[] }>('/service-items', {
      params: {
        search: debouncedSearch || undefined,
        categoryId: categoryFilter === 'all' ? undefined : categoryFilter,
        activeOnly: activeOnly || undefined,
      },
    })).data.data,
    placeholderData: keepPreviousData,
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['invoice-line-categories'],
    queryFn: async () => (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data.data,
  })

  const columns = 8 + (canSeeFee ? 1 : 0)
  const costPlus = form.pricingType === 'cost_plus_percent'
  // A role that was granted catalog.manage without costs.view never receives the current fee, so editing a cost-plus
  // item must not demand it (and must not send an empty one, which would clear it).
  const feeIsHidden = !canSeeFee && editing?.pricing_type === 'cost_plus_percent'
  // Prices exist → the API refuses a type change, so the picker is locked instead of failing after the fact.
  const typeLocked = !!editing && editing.prices_count > 0

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        categoryId: form.categoryId,
        name: form.name,
        pricingType: form.pricingType,
        unit: form.unit.trim() === '' ? null : form.unit,
        isActive: form.isActive,
      }
      if (!editing) body.code = form.code
      // Not sent for other types: the API refuses a fee on them and clears the stored one on a type change.
      if (costPlus && (!feeIsHidden || form.defaultFeePct !== '')) {
        body.defaultFeePct = form.defaultFeePct === '' ? null : form.defaultFeePct
      }
      return editing ? api.put(`/service-items/${editing.id}`, body) : api.post('/service-items', body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDialogOpen(false)
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const remove = useMutation({
    mutationFn: (item: ServiceItem) => api.delete(`/service-items/${item.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => { setEditing(null); setForm(emptyForm); setFieldErrors({}); setDialogOpen(true) }
  const openEdit = (item: ServiceItem) => {
    setEditing(item)
    setFieldErrors({})
    setForm({
      categoryId: item.category_id,
      code: item.code,
      name: item.name,
      pricingType: item.pricing_type,
      unit: item.unit ?? '',
      defaultFeePct: item.default_fee_pct ?? '',
      isActive: item.is_active,
    })
    setDialogOpen(true)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('reference.serviceItems')}</h1>
          <p className="text-sm text-muted-foreground">{t('reference.catalog.subtitle')}</p>
        </div>
        {canManage && (
          <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('reference.catalog.addItem')}</Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input className="max-w-xs" placeholder={t('common.search')} aria-label={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-56" aria-label={t('reference.catalog.category')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('reference.catalog.allCategories')}</SelectItem>
            {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={activeOnly} onCheckedChange={(v) => setActiveOnly(v === true)} />
          {t('reference.catalog.activeOnly')}
        </label>
      </div>
      {!isLoading && !isError && <p className="text-sm text-muted-foreground">{t('common.total', { count: rows.length })}</p>}

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('reference.catalog.code')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('reference.catalog.category')}</TableHead>
              <TableHead>{t('reference.catalog.pricingTypeLabel')}</TableHead>
              <TableHead>{t('reference.catalog.unit')}</TableHead>
              {canSeeFee && <TableHead className="text-right">{t('reference.catalog.defaultFee')}</TableHead>}
              <TableHead className="text-center">{t('reference.catalog.prices')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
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
                  <EmptyState icon={<Tags />} title={t('common.noData')} description={t('reference.catalog.noItems')} />
                </TableCell>
              </TableRow>
            )}
            {rows.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="font-mono text-sm">{item.code}</TableCell>
                <TableCell className="font-medium">{item.name}</TableCell>
                <TableCell>{item.category?.name ?? '—'}</TableCell>
                <TableCell>{t(`reference.catalog.pricingType.${item.pricing_type}`)}</TableCell>
                <TableCell>{item.unit ?? '—'}</TableCell>
                {canSeeFee && (
                  <TableCell className="text-right tabular-nums">
                    {item.default_fee_pct == null ? '—' : `${item.default_fee_pct}%`}
                  </TableCell>
                )}
                <TableCell className="text-center">
                  {item.pricing_type === 'ad_hoc' ? '—' : (
                    <Button
                      variant="outline" size="sm" className="h-7 min-w-9 px-2 tabular-nums"
                      aria-label={t('reference.catalog.pricesOf', { code: item.code })}
                      onClick={() => setPricesFor(item)}
                    >
                      {item.prices_count}
                    </Button>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={item.is_active ? 'secondary' : 'outline'}>
                    {item.is_active ? t('common.active') : t('common.inactive')}
                  </Badge>
                </TableCell>
                <TableCell>
                  {canManage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={t('common.actions')}><MoreHorizontal className="size-4" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEdit(item)}>
                          <Pencil className="mr-2 size-4" /> {t('common.edit')}
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteTarget(item)}>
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
            <DialogTitle>{editing ? t('reference.catalog.editItem') : t('reference.catalog.addItem')}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="grid gap-2">
              <Label htmlFor="item-category">{t('reference.catalog.category')} *</Label>
              <Select value={form.categoryId || undefined} onValueChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}>
                <SelectTrigger id="item-category" aria-invalid={!!fieldErrors.categoryId}><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>
                  {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldError message={fieldErrors.categoryId} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="item-code">{t('reference.catalog.code')} *</Label>
                <Input
                  id="item-code" required maxLength={50}
                  readOnly={!!editing} className={editing ? 'bg-muted font-mono' : 'font-mono'}
                  aria-invalid={!!fieldErrors.code}
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                />
                {editing && <p className="text-xs text-muted-foreground">{t('reference.catalog.codeLocked')}</p>}
                <FieldError message={fieldErrors.code} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="item-unit">{t('reference.catalog.unit')}</Label>
                <Input
                  id="item-unit" maxLength={50}
                  aria-invalid={!!fieldErrors.unit}
                  value={form.unit}
                  onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                />
                <FieldError message={fieldErrors.unit} />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="item-name">{t('common.name')} *</Label>
              <Input
                id="item-name" required maxLength={255}
                aria-invalid={!!fieldErrors.name}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <FieldError message={fieldErrors.name} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="item-pricing-type">{t('reference.catalog.pricingTypeLabel')} *</Label>
              <Select
                value={form.pricingType} disabled={typeLocked}
                onValueChange={(v) => setForm((f) => ({ ...f, pricingType: v as ServicePricingType }))}
              >
                <SelectTrigger id="item-pricing-type" aria-invalid={!!fieldErrors.pricingType}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRICING_TYPES.map((p) => <SelectItem key={p} value={p}>{t(`reference.catalog.pricingType.${p}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              {typeLocked && <p className="text-xs text-muted-foreground">{t('reference.catalog.pricingTypeLocked')}</p>}
              <FieldError message={fieldErrors.pricingType} />
            </div>

            {costPlus && (
              <div className="grid gap-2">
                <Label htmlFor="item-default-fee">{t('reference.catalog.defaultFee')}{feeIsHidden ? '' : ' *'}</Label>
                <Input
                  id="item-default-fee" type="number" required={!feeIsHidden} min={0} max={999.99} step="0.01" inputMode="decimal"
                  aria-invalid={!!fieldErrors.defaultFeePct}
                  value={form.defaultFeePct}
                  onChange={(e) => setForm((f) => ({ ...f, defaultFeePct: e.target.value }))}
                />
                {feeIsHidden && <p className="text-xs text-muted-foreground">{t('reference.catalog.defaultFeeKeep')}</p>}
                <FieldError message={fieldErrors.defaultFeePct} />
              </div>
            )}

            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.isActive} onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v === true }))} />
              {t('common.active')}
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending || !form.categoryId || !form.name.trim() || !form.code.trim()}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <CatalogPricesDialog item={pricesFor} onClose={() => setPricesFor(null)} canManage={canManage} canSeeFee={canSeeFee} />

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('reference.catalog.confirmDeleteItemBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
