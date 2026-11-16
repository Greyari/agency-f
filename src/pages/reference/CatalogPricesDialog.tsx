import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { CURRENCIES, type Currency } from '@/lib/currency'
import { formatAmount, formatDate } from '@/lib/format'
import { clientLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import type { ServiceItem, ServiceItemPrice } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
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
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { FieldError } from '@/components/ui/field-error'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { Plus, Pencil, Trash2, Tag } from 'lucide-react'

// Module-level so the option source keeps one identity across renders (same as the other pages).
const activeClientLookup = clientLookup(true)

/** The API accepts dates from 1900-01-01 to 2999-12-31; the same bounds stop a five-digit year typed into the picker. */
const DATE_MIN = '1900-01-01'
const DATE_MAX = '2999-12-31'

type PriceForm = {
  clientId: string | null
  currency: Currency
  unitPrice: string
  feePct: string
  validFrom: string
  validTo: string
  notes: string
}
const emptyForm: PriceForm = { clientId: null, currency: 'USD', unitPrice: '', feePct: '', validFrom: '', validTo: '', notes: '' }

/** Prices are stored with two decimals in every currency, so show both rather than rounding IDR. */
const amount = (value: string | null) => formatAmount(value)

/**
 * The dated prices of one catalog item. Everyone who can open the catalog can read them; adding, editing and
 * removing needs `canManage`, and the fee column needs `canSeeFee` (the API leaves `fee_pct` out otherwise).
 */
export default function CatalogPricesDialog({ item, onClose, canManage, canSeeFee }: {
  item: ServiceItem | null
  onClose: () => void
  canManage: boolean
  canSeeFee: boolean
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const costPlus = item?.pricing_type === 'cost_plus_percent'
  const showFee = costPlus && canSeeFee
  const columns = 5 + (item?.pricing_type === 'fixed_unit' ? 1 : 0) + (showFee ? 1 : 0) + (canManage ? 1 : 0)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ServiceItemPrice | null>(null)
  const [form, setForm] = useState<PriceForm>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<ServiceItemPrice | null>(null)
  const dirty = useDirty(formOpen, form)

  const { data: prices = [], isLoading, isError, refetch } = useQuery({
    // Starts with ['service-items'] on purpose: invalidating that prefix after a write refreshes the list's price
    // counts and this table together.
    queryKey: ['service-items', item?.id, 'prices'],
    enabled: !!item,
    queryFn: async () => (await api.get<{ data: ServiceItemPrice[] }>(`/service-items/${item!.id}/prices`)).data.data,
  })

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['service-items'] })
  }

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        clientId: form.clientId,
        currency: form.currency,
        validFrom: form.validFrom,
        validTo: form.validTo === '' ? null : form.validTo,
        notes: form.notes.trim() === '' ? null : form.notes.trim(),
      }
      if (item!.pricing_type === 'fixed_unit') {
        body.unitPrice = form.unitPrice === '' ? null : form.unitPrice
      } else if (canSeeFee || form.feePct !== '') {
        // Without costs.view the current fee is not shown, so an untouched field must not be sent as "clear it".
        body.feePct = form.feePct === '' ? null : form.feePct
      }
      return editing ? api.put(`/service-item-prices/${editing.id}`, body) : api.post(`/service-items/${item!.id}/prices`, body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setFormOpen(false)
      invalidate()
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const remove = useMutation({
    mutationFn: (price: ServiceItemPrice) => api.delete(`/service-item-prices/${price.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => { setEditing(null); setForm(emptyForm); setFieldErrors({}); setFormOpen(true) }
  const openEdit = (p: ServiceItemPrice) => {
    setEditing(p)
    setFieldErrors({})
    setForm({
      clientId: p.client_id,
      currency: p.currency,
      unitPrice: p.unit_price ?? '',
      feePct: p.fee_pct ?? '',
      validFrom: p.valid_from,
      validTo: p.valid_to ?? '',
      notes: p.notes ?? '',
    })
    setFormOpen(true)
  }

  return (
    <>
      <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{item ? t('reference.catalog.pricesTitle', { code: item.code, name: item.name }) : ''}</DialogTitle>
            <DialogDescription>{item ? t(`reference.catalog.pricingType.${item.pricing_type}`) : ''}</DialogDescription>
          </DialogHeader>

          {canManage && (
            <div className="flex justify-end">
              <Button size="sm" onClick={openCreate}><Plus className="mr-1 size-4" /> {t('reference.catalog.addPrice')}</Button>
            </div>
          )}

          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('reference.catalog.client')}</TableHead>
                  <TableHead>{t('reference.catalog.currency')}</TableHead>
                  {item?.pricing_type === 'fixed_unit' && <TableHead className="text-right">{t('reference.catalog.unitPrice')}</TableHead>}
                  {showFee && (
                    <TableHead className="text-right">
                      {t('reference.catalog.feePct')}
                      <span className="block text-xs font-normal whitespace-nowrap text-muted-foreground">{t('reference.catalog.feeHint')}</span>
                    </TableHead>
                  )}
                  <TableHead className="whitespace-nowrap">{t('reference.catalog.validFrom')}</TableHead>
                  <TableHead className="whitespace-nowrap">{t('reference.catalog.validTo')}</TableHead>
                  <TableHead>{t('common.notes')}</TableHead>
                  {canManage && <TableHead className="w-24" />}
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
                {!isLoading && !isError && prices.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={columns} className="h-40">
                      <EmptyState icon={<Tag />} title={t('common.noData')} description={t('reference.catalog.noPrices')} />
                    </TableCell>
                  </TableRow>
                )}
                {prices.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.client?.name ?? t('reference.catalog.generalPrice')}</TableCell>
                    <TableCell>{p.currency}</TableCell>
                    {item?.pricing_type === 'fixed_unit' && <TableCell className="text-right tabular-nums">{amount(p.unit_price)}</TableCell>}
                    {showFee && <TableCell className="text-right tabular-nums">{p.fee_pct == null ? '—' : `${p.fee_pct}%`}</TableCell>}
                    <TableCell className="whitespace-nowrap">{formatDate(p.valid_from)}</TableCell>
                    <TableCell className="whitespace-nowrap">{p.valid_to ? formatDate(p.valid_to) : t('reference.catalog.noEnd')}</TableCell>
                    <TableCell className="max-w-48 truncate" title={p.notes ?? undefined}>{p.notes ?? '—'}</TableCell>
                    {canManage && (
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" className="size-8" aria-label={t('common.edit')} onClick={() => openEdit(p)}>
                            <Pencil className="size-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="size-8 text-destructive hover:text-destructive" aria-label={t('common.delete')} onClick={() => setDeleteTarget(p)}>
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add / edit one price. A second modal on top of the list: Radix stacks them and only the top one dismisses. */}
      <Dialog open={formOpen} onOpenChange={setFormOpen} dirty={dirty}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? t('reference.catalog.editPrice') : t('reference.catalog.addPrice')}</DialogTitle>
            <DialogDescription>{item ? `${item.code} · ${item.name}` : ''}</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            {fieldErrors.item && <FieldError message={fieldErrors.item} />}

            <div className="grid gap-2">
              <Label>{t('reference.catalog.client')}</Label>
              <SearchableSelect
                {...activeClientLookup}
                aria-label={t('reference.catalog.client')}
                aria-invalid={!!fieldErrors.clientId}
                placeholder={t('reference.catalog.generalPricePlaceholder')}
                clearable
                value={form.clientId}
                onChange={(v) => setForm((f) => ({ ...f, clientId: v }))}
              />
              <FieldError message={fieldErrors.clientId} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="price-currency">{t('reference.catalog.currency')} *</Label>
                <Select value={form.currency} onValueChange={(v) => setForm((f) => ({ ...f, currency: v as Currency }))}>
                  <SelectTrigger id="price-currency" aria-invalid={!!fieldErrors.currency}><SelectValue /></SelectTrigger>
                  <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
                <FieldError message={fieldErrors.currency} />
              </div>

              {item?.pricing_type === 'fixed_unit' ? (
                <div className="grid gap-2">
                  <Label htmlFor="price-unit-price">{t('reference.catalog.unitPrice')} *</Label>
                  <Input
                    id="price-unit-price" type="number" required min={0} step="0.01" inputMode="decimal"
                    aria-invalid={!!fieldErrors.unitPrice}
                    value={form.unitPrice}
                    onChange={(e) => setForm((f) => ({ ...f, unitPrice: e.target.value }))}
                  />
                  <FieldError message={fieldErrors.unitPrice} />
                </div>
              ) : (
                <div className="grid gap-2">
                  <Label htmlFor="price-fee-pct">{t('reference.catalog.feePct')}</Label>
                  <Input
                    id="price-fee-pct" type="number" min={0} max={999.99} step="0.01" inputMode="decimal"
                    aria-invalid={!!fieldErrors.feePct}
                    value={form.feePct}
                    onChange={(e) => setForm((f) => ({ ...f, feePct: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">
                    {canSeeFee || !editing ? t('reference.catalog.feeHint') : t('reference.catalog.defaultFeeKeep')}
                  </p>
                  <FieldError message={fieldErrors.feePct} />
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="price-valid-from">{t('reference.catalog.validFrom')} *</Label>
                <Input
                  id="price-valid-from" type="date" required min={DATE_MIN} max={form.validTo || DATE_MAX}
                  aria-invalid={!!fieldErrors.validFrom}
                  value={form.validFrom}
                  onChange={(e) => setForm((f) => ({ ...f, validFrom: e.target.value }))}
                />
                <FieldError message={fieldErrors.validFrom} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="price-valid-to">{t('reference.catalog.validTo')}</Label>
                <Input
                  id="price-valid-to" type="date" min={form.validFrom || DATE_MIN} max={DATE_MAX}
                  aria-invalid={!!fieldErrors.validTo}
                  value={form.validTo}
                  onChange={(e) => setForm((f) => ({ ...f, validTo: e.target.value }))}
                />
                <FieldError message={fieldErrors.validTo} />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="price-notes">{t('common.notes')}</Label>
              <Textarea
                id="price-notes" rows={2} maxLength={1000}
                aria-invalid={!!fieldErrors.notes}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
              <FieldError message={fieldErrors.notes} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending || !form.validFrom}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('reference.catalog.confirmDeletePriceBody')}</AlertDialogDescription>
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
    </>
  )
}
