/**
 * ============================================================================
 * @file CrewBatchItemDialog.tsx
 * @description Modal tambah item Job Sheet massal berdasarkan Call Crew Roster:
 *              pengguna memilih layanan/deskripsi, tanggal, qty, serta mencentang
 *              beberapa kru sekaligus lalu sistem membuat 1 baris per kru dalam
 *              satu transaksi (`POST /job-orders/{id}/items` dengan `crewIds`).
 *
 * ALUR KERJA (CREW BATCH ITEM ADD FLOW):
 * 1. Memuat daftar kru terdaftar dari `GET /job-orders/{id}/crew` dan kategori
 *    invoice line dari `GET /invoice-line-categories`.
 * 2. Pengguna memilih item katalog (opsional), mengisi deskripsi/tanggal/qty,
 *    serta memilih satu atau banyak kru (atau filter cepat On-Signer/Off-Signer).
 * 3. Mengirim `POST /job-orders/{id}/items` dengan `crewIds: string[]`, lalu
 *    menyegarkan daftar item job sheet, ringkasan billing, dan diff revisi.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { CheckSquare, Users } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { categoryToOption, seenServiceItem, serviceItemLookup } from '@/lib/lookups'
import type {
  InvoiceLineCategory,
  JobOrder,
  JobOrderCrew,
  JobOrderItemSource,
} from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// ============================================================================
// 1. KOMPONEN UTAMA (CREW BATCH ITEM DIALOG)
// ============================================================================

/**
 * Dialog untuk membuat beberapa baris Job Sheet sekaligus dari Call Crew Roster.
 */
export default function CrewBatchItemDialog({
  open,
  onOpenChange,
  jobOrder,
  canPrice,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  jobOrder: Pick<JobOrder, 'id' | 'currency'>
  canPrice: boolean
  onCreated: () => void
}) {
  // --- A. State & Lookup ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const catalogSource = useMemo(() => serviceItemLookup(), [])

  const [serviceItemId, setServiceItemId] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [source, setSource] = useState<JobOrderItemSource>('by_request')
  const [serviceDate, setServiceDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [qty, setQty] = useState('1')
  const [unitPrice, setUnitPrice] = useState('')
  const [selectedCrewIds, setSelectedCrewIds] = useState<string[]>([])

  // [Tahap 1] Muat daftar kru kapal & kategori layanan saat dialog terbuka
  const { data: crew = [], isLoading: crewLoading } = useQuery({
    queryKey: ['job-order-crew', jobOrder.id],
    enabled: open,
    queryFn: async () =>
      (await api.get<{ data: JobOrderCrew[] }>(`/job-orders/${jobOrder.id}/crew`)).data.data,
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['invoice-line-categories'],
    enabled: open,
    queryFn: async () =>
      (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data.data,
  })
  const categoryOptions = useMemo(() => categories.map(categoryToOption), [categories])

  const selectedSet = useMemo(() => new Set(selectedCrewIds), [selectedCrewIds])

  const toggleCrew = (id: string) => {
    setSelectedCrewIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  // --- B. Mutasi Buat Item Massal ---
  // [Tahap 2] Kirim 1 permintaan POST dengan `crewIds` untuk membuat 1 baris per kru
  const submit = useMutation({
    mutationFn: () =>
      api.post(`/job-orders/${jobOrder.id}/items`, {
        serviceItemId: serviceItemId ?? null,
        description: description.trim(),
        categoryId,
        source,
        serviceDate,
        qty: Number(qty) || 1,
        crewIds: selectedCrewIds,
        ...(canPrice && unitPrice.trim() ? { unitPrice: unitPrice.trim() } : {}),
      }),
    onSuccess: () => {
      toast.success(
        isId
          ? `${selectedCrewIds.length} baris tagihan kru berhasil dibuat.`
          : `Created ${selectedCrewIds.length} billing item(s) for selected crew.`,
      )
      setSelectedCrewIds([])
      setDescription('')
      setServiceItemId(null)
      setUnitPrice('')
      onOpenChange(false)
      onCreated()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const canSubmit =
    description.trim().length > 0 &&
    categoryId.length > 0 &&
    selectedCrewIds.length > 0 &&
    Number(qty) > 0 &&
    !submit.isPending

  // --- C. Render Dialog Multi-Pilih Kru ---
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto rounded-2xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="size-4" />
            {t('board.crewMultiSelect')}
          </DialogTitle>
          <DialogDescription>
            {isId
              ? 'Pilih layanan dan centang kru terkait — sistem otomatis membuat 1 baris per kru.'
              : 'Pick a service and check crew members — the system generates 1 billing line per selected crew.'}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSubmit) submit.mutate()
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2 sm:col-span-2">
              <Label>{t('jobSheet.form.catalogItem')}</Label>
              <SearchableSelect
                {...catalogSource}
                aria-label={t('jobSheet.form.catalogItem')}
                placeholder={t('jobSheet.noCatalogItem')}
                clearable
                value={serviceItemId}
                onChange={(v) => {
                  const picked = seenServiceItem(v)
                  setServiceItemId(v)
                  if (picked) {
                    setDescription((d) => d || picked.name)
                    setCategoryId(picked.category_id)
                  }
                }}
              />
            </div>

            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="batch-desc">{t('jobSheet.form.description')} *</Label>
              <Input
                id="batch-desc"
                required
                placeholder={isId ? 'Mis. Crew Clearance On-Signer' : 'e.g. Crew Clearance On-Signer'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="grid gap-2">
              <Label>{t('jobSheet.form.category')} *</Label>
              <SearchableSelect
                aria-label={t('jobSheet.form.category')}
                options={categoryOptions}
                value={categoryId || null}
                onChange={(v) => setCategoryId(v ?? '')}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="batch-source">{t('jobSheet.form.source')}</Label>
              <Select
                value={source}
                onValueChange={(v) => setSource(v as JobOrderItemSource)}
              >
                <SelectTrigger id="batch-source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="contract">{t('jobSheet.source.contract')}</SelectItem>
                  <SelectItem value="by_request">{t('jobSheet.source.by_request')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="batch-date">{t('jobSheet.form.serviceDate')} *</Label>
              <Input
                id="batch-date"
                type="date"
                required
                value={serviceDate}
                onChange={(e) => setServiceDate(e.target.value)}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="batch-qty">{t('jobSheet.form.qty')} *</Label>
              <Input
                id="batch-qty"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </div>

            {canPrice && (
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="batch-unit-price">
                  {t('jobSheet.form.unitPrice')} ({jobOrder.currency})
                </Label>
                <Input
                  id="batch-unit-price"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={t('jobSheet.form.unitPriceHint')}
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Pemilih Multi-Kru */}
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="flex items-center gap-1.5 text-sm font-semibold">
                <CheckSquare className="size-4" />
                {t('board.crewRoster')} ({selectedCrewIds.length}/{crew.length})
              </Label>

              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-full px-2.5 text-xs"
                  onClick={() => setSelectedCrewIds(crew.map((c) => c.id))}
                >
                  {isId ? 'Pilih Semua' : 'Select All'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-full px-2.5 text-xs"
                  onClick={() =>
                    setSelectedCrewIds(
                      crew.filter((c) => c.role_type === 'on_signer').map((c) => c.id),
                    )
                  }
                >
                  {t('board.roleOnSigner')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-full px-2.5 text-xs"
                  onClick={() =>
                    setSelectedCrewIds(
                      crew.filter((c) => c.role_type === 'off_signer').map((c) => c.id),
                    )
                  }
                >
                  {t('board.roleOffSigner')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 rounded-full px-2.5 text-xs"
                  onClick={() => setSelectedCrewIds([])}
                >
                  {isId ? 'Kosongkan' : 'Clear'}
                </Button>
              </div>
            </div>

            {crewLoading ? (
              <p className="text-xs text-muted-foreground">{t('common.loading')}</p>
            ) : crew.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {isId
                  ? 'Belum ada kru di tab Crew Roster. Tambahkan kru terlebih dahulu.'
                  : 'No crew in Crew Roster yet. Add crew members in the Crew Roster tab first.'}
              </p>
            ) : (
              <div className="grid max-h-52 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {crew.map((member) => {
                  const checked = selectedSet.has(member.id)
                  return (
                    <label
                      key={member.id}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                        checked
                          ? 'border-primary bg-primary/5'
                          : 'border-border bg-card hover:bg-muted/40'
                      }`}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleCrew(member.id)}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                        {member.name}
                      </span>
                      <Badge variant="outline" className="shrink-0 rounded-full px-1.5 py-0 text-[10px]">
                        {member.role_type}
                      </Badge>
                    </label>
                  )
                })}
              </div>
            )}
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
              className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
              disabled={!canSubmit}
            >
              {submit.isPending
                ? t('common.saving')
                : `${t('common.add')} (${selectedCrewIds.length})`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
