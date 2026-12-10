/**
 * ============================================================================
 * @file CatalogPage.tsx
 * @description Halaman Daftar Tarif (Tariff Menu) layanan keagenan yang disusun
 *              ke dalam 3 bagian resmi General Quotation PDF (`I`, `II`, `III`)
 *              dengan dukungan tab pengelola Kategori Baris Invoice sekunder,
 *              filter bagian/kategori/status aktif, unduh PDF General Quotation,
 *              dan tautan ke halaman aturan harga per item.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. State & Hak Akses: Memeriksa izin `catalog.manage`, `categories.manage`,
 *    dan `costs.view` (melihat kolom fee default).
 * 2. Pengambilan Data: Memuat item tarif via `GET /service-items` (dikelompokkan
 *    per `quotation_section` `'I' | 'II' | 'III'`) dan kategori via
 *    `GET /invoice-line-categories`.
 * 3. CRUD & Navigasi: Mengelola item tarif (termasuk `quotationSection`) serta
 *    kategori baris invoice, plus navigasi ke `/reference/catalog/:id/prices`.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Download, Layers, LayoutGrid, List, Pencil, Plus, Search, Tag, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { downloadFile } from '@/lib/download'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type {
  InvoiceLineCategory,
  QuotationSection,
  ServiceItem,
  ServicePricingType,
} from '@/types'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import PageHeader from '@/components/PageHeader'
import TariffCanvasView from './TariffCanvasView'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

const QUOTATION_SECTIONS: QuotationSection[] = ['I', 'II', 'III']

const PRICING_TYPES: ServicePricingType[] = [
  'fixed_unit',
  'cost_plus_percent',
  'ad_hoc',
  'gt_block_rate',
  'fixed_plus_gt_min',
  'tiered_gt_flat',
  'tiered_gt_hourly',
]

/**
 * Struktur state form tambah/edit item katalog layanan.
 */
type Form = {
  categoryId: string
  quotationSection: QuotationSection
  code: string
  name: string
  pricingType: ServicePricingType
  unit: string
  defaultFeePct: string
  isActive: boolean
}

const emptyForm: Form = {
  categoryId: '',
  quotationSection: 'I',
  code: '',
  name: '',
  pricingType: 'fixed_unit',
  unit: '',
  defaultFeePct: '',
  isActive: true,
}

/**
 * Ringkasan singkat rumus `formula_config` untuk lencana transparansi tarif GR (Gross Ton).
 */
function formatFormulaSummary(item: ServiceItem): string | null {
  const cfg = item.formula_config
  if (!cfg || typeof cfg !== 'object') return null
  if (item.pricing_type === 'gt_block_rate' && 'gt_block' in cfg) {
    return `per ${String(cfg.gt_block)} GR × ${String(cfg.day_block ?? 1)}d`
  }
  if (item.pricing_type === 'fixed_plus_gt_min' && 'min_gt' in cfg) {
    return `min ${String(cfg.min_gt)} GR`
  }
  if (
    (item.pricing_type === 'tiered_gt_flat' || item.pricing_type === 'tiered_gt_hourly') &&
    Array.isArray(cfg.tiers)
  ) {
    return `${cfg.tiers.length} GR tiers`
  }
  return null
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman Daftar Tarif (Bagian I–III Quotation) & Kategori Baris Invoice sekunder.
 */
export default function CatalogPage() {
  // --- A. State, Filter & Hak Akses ---
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()
  const canManage = useCan('catalog.manage')
  const canManageCategories = useCan('categories.manage')
  const canSeeFee = useCan('costs.view')

  const [mainTab, setMainTab] = useState<'tariffs' | 'categories'>('tariffs')
  const viewMode: 'canvas' | 'list' = searchParams.get('view') === 'canvas' ? 'canvas' : 'list'
  const setViewMode = (mode: 'canvas' | 'list') => {
    const next = new URLSearchParams(searchParams)
    if (mode === 'canvas') {
      next.set('view', 'canvas')
    } else {
      next.delete('view')
    }
    setSearchParams(next, { replace: true })
  }
  const [sectionFilter, setSectionFilter] = useState<'all' | QuotationSection>('all')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [activeOnly, setActiveOnly] = useState(false)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ServiceItem | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<ServiceItem | null>(null)
  const [quotationBusy, setQuotationBusy] = useState(false)
  const dirty = useDirty(dialogOpen, form)

  // State CRUD sekunder untuk tab Kategori Baris Invoice
  const [catDialogOpen, setCatDialogOpen] = useState(false)
  const [catEditing, setCatEditing] = useState<InvoiceLineCategory | null>(null)
  const [catName, setCatName] = useState('')
  const [catDeleteTarget, setCatDeleteTarget] = useState<InvoiceLineCategory | null>(null)
  const catDirty = useDirty(catDialogOpen, catName)

  const downloadQuotation = async () => {
    setQuotationBusy(true)
    try {
      await downloadFile('/quotation/pdf', 'AST-General-Quotation.pdf')
    } catch {
      toast.error(t('reference.catalog.quotationFailed'))
    } finally {
      setQuotationBusy(false)
    }
  }

  // --- B. Pengambilan Data & Mutasi CRUD ---
  // [Tahap 1] Muat daftar item tarif & kategori
  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['service-items', { search: debouncedSearch, categoryId: categoryFilter, activeOnly }],
    queryFn: async () =>
      (
        await api.get<{ data: ServiceItem[] }>('/service-items', {
          params: {
            search: debouncedSearch || undefined,
            categoryId: categoryFilter === 'all' ? undefined : categoryFilter,
            activeOnly: activeOnly || undefined,
          },
        })
      ).data.data,
    placeholderData: keepPreviousData,
  })

  const {
    data: categories = [],
    isLoading: catLoading,
    isError: catError,
    refetch: refetchCategories,
  } = useQuery({
    queryKey: ['invoice-line-categories'],
    queryFn: async () =>
      (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data.data,
  })

  const groupedBySection = useMemo(() => {
    const map: Record<QuotationSection, ServiceItem[]> = { I: [], II: [], III: [] }
    for (const item of rows) {
      const sec: QuotationSection =
        item.quotation_section === 'II' || item.quotation_section === 'III'
          ? item.quotation_section
          : 'I'
      map[sec].push(item)
    }
    return map
  }, [rows])

  const visibleSections = useMemo(
    () =>
      sectionFilter === 'all'
        ? QUOTATION_SECTIONS.filter((sec) => groupedBySection[sec].length > 0)
        : [sectionFilter],
    [sectionFilter, groupedBySection],
  )

  const filteredRowsCount = useMemo(
    () => visibleSections.reduce((sum, sec) => sum + groupedBySection[sec].length, 0),
    [visibleSections, groupedBySection],
  )

  const costPlus = form.pricingType === 'cost_plus_percent'
  // Peran dengan `catalog.manage` tanpa `costs.view` tidak menerima fee; jangan wajibkan atau kirim kosong saat edit.
  const feeIsHidden = !canSeeFee && editing?.pricing_type === 'cost_plus_percent'
  // Item yang sudah punya harga tidak boleh mengubah `pricingType` di backend.
  const typeLocked = !!editing && editing.prices_count > 0

  // [Tahap 2] Simpan pembuatan atau pembaruan item tarif
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        categoryId: form.categoryId,
        quotationSection: form.quotationSection,
        name: form.name,
        pricingType: form.pricingType,
        unit: form.unit.trim() === '' ? null : form.unit,
        isActive: form.isActive,
      }
      if (!editing) body.code = form.code
      // Hanya kirim `defaultFeePct` untuk tipe cost-plus agar tipe lain tidak ditolak API.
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

  // [Tahap 3] Hapus item tarif setelah konfirmasi
  const remove = useMutation({
    mutationFn: (item: ServiceItem) => api.delete(`/service-items/${item.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      void qc.invalidateQueries({ queryKey: ['service-items'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  // [Tahap 4] Mutasi CRUD sekunder Kategori Baris Invoice
  const saveCategory = useMutation({
    mutationFn: () =>
      catEditing
        ? api.put(`/invoice-line-categories/${catEditing.id}`, { name: catName })
        : api.post('/invoice-line-categories', { name: catName }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      setCatDialogOpen(false)
      void qc.invalidateQueries({ queryKey: ['invoice-line-categories'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const removeCategory = useMutation({
    mutationFn: (cat: InvoiceLineCategory) => api.delete(`/invoice-line-categories/${cat.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setCatDeleteTarget(null)
      void qc.invalidateQueries({ queryKey: ['invoice-line-categories'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = (defaultSection?: QuotationSection) => {
    setEditing(null)
    setForm({
      ...emptyForm,
      quotationSection:
        defaultSection ?? (sectionFilter !== 'all' ? sectionFilter : 'I'),
    })
    setFieldErrors({})
    setDialogOpen(true)
  }

  const openEdit = (item: ServiceItem) => {
    setEditing(item)
    setFieldErrors({})
    setForm({
      categoryId: item.category_id,
      quotationSection:
        item.quotation_section === 'II' || item.quotation_section === 'III'
          ? item.quotation_section
          : 'I',
      code: item.code,
      name: item.name,
      pricingType: item.pricing_type,
      unit: item.unit ?? '',
      defaultFeePct: item.default_fee_pct ?? '',
      isActive: item.is_active,
    })
    setDialogOpen(true)
  }

  // Konfigurasi kolom & aksi untuk ResponsiveTable item tarif
  const columns: TableColumn<ServiceItem>[] = [
    {
      key: 'code',
      header: t('reference.catalog.code'),
      className: 'whitespace-nowrap',
      render: (item) => (
        <span className="font-mono text-xs font-semibold text-foreground">{item.code}</span>
      ),
    },
    {
      key: 'name',
      header: t('common.name'),
      render: (item) => (
        <div className="space-y-0.5">
          <div className="font-medium">{item.name}</div>
          {item.category?.name && (
            <div className="text-xs text-muted-foreground">{item.category.name}</div>
          )}
        </div>
      ),
    },
    {
      key: 'pricingType',
      header: t('reference.catalog.pricingTypeLabel'),
      render: (item) => {
        const formulaHint = formatFormulaSummary(item)
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="font-normal">
              {t(`reference.catalog.pricingType.${item.pricing_type}`)}
            </Badge>
            {formulaHint && (
              <span className="font-mono text-[11px] text-muted-foreground">{formulaHint}</span>
            )}
          </div>
        )
      },
    },
    {
      key: 'unit',
      header: t('reference.catalog.unit'),
      render: (item) => item.unit ?? '—',
    },
    ...(canSeeFee
      ? [
          {
            key: 'defaultFee',
            header: t('reference.catalog.defaultFee'),
            align: 'right' as const,
            render: (item: ServiceItem) => (
              <span className="tabular-nums">
                {item.default_fee_pct == null ? '—' : `${item.default_fee_pct}%`}
              </span>
            ),
          } satisfies TableColumn<ServiceItem>,
        ]
      : []),
    {
      key: 'prices',
      header: t('reference.catalog.prices'),
      align: 'center',
      render: (item) =>
        item.pricing_type === 'ad_hoc' ? (
          '—'
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="h-7 min-w-9 rounded-full px-2.5 tabular-nums"
            aria-label={t('reference.catalog.pricesOf', { code: item.code })}
            onClick={(e) => {
              e.stopPropagation()
              navigate(`/reference/catalog/${item.id}/prices`)
            }}
          >
            {item.prices_count}
          </Button>
        ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (item) => (
        <Badge variant={item.is_active ? 'secondary' : 'outline'}>
          {item.is_active ? t('common.active') : t('common.inactive')}
        </Badge>
      ),
    },
  ]

  const actions: RowAction<ServiceItem>[] = canManage
    ? [
        {
          key: 'edit',
          label: t('common.edit'),
          icon: Pencil,
          onClick: openEdit,
        },
        {
          key: 'delete',
          label: t('common.delete'),
          icon: Trash2,
          destructive: true,
          onClick: setDeleteTarget,
        },
      ]
    : []

  const categoryColumns: TableColumn<InvoiceLineCategory>[] = [
    {
      key: 'name',
      header: t('common.name'),
      render: (cat) => <span className="font-medium">{cat.name}</span>,
    },
  ]

  const categoryActions: RowAction<InvoiceLineCategory>[] = canManageCategories
    ? [
        {
          key: 'edit',
          label: t('common.edit'),
          icon: Pencil,
          onClick: (cat) => {
            setCatEditing(cat)
            setCatName(cat.name)
            setCatDialogOpen(true)
          },
        },
        {
          key: 'delete',
          label: t('common.delete'),
          icon: Trash2,
          destructive: true,
          onClick: setCatDeleteTarget,
        },
      ]
    : []

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-5">
      {/* Header Halaman */}
      <PageHeader
        breadcrumbs={[{ label: t('reference.tariffMenuTitle') }]}
        title={t('reference.tariffMenuTitle')}
        subtitle={t('reference.tariffMenuSubtitle')}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-4 gap-1.5"
              disabled={quotationBusy}
              onClick={() => void downloadQuotation()}
            >
              <Download className="size-4" />
              {quotationBusy ? t('invoices.downloading') : t('reference.catalog.downloadQuotation')}
            </Button>
            {mainTab === 'tariffs' && canManage && (
              <Button
                size="sm"
                className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
                onClick={() => openCreate()}
              >
                <Plus className="size-4" />
                {t('reference.catalog.addItem')}
              </Button>
            )}
            {mainTab === 'categories' && canManageCategories && (
              <Button
                size="sm"
                className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
                onClick={() => {
                  setCatEditing(null)
                  setCatName('')
                  setCatDialogOpen(true)
                }}
              >
                <Plus className="size-4" />
                {t('common.add')}
              </Button>
            )}
          </>
        }
      />

      {/* Tab Utama: Daftar Tarif (Bagian I-III) vs Kategori Baris Sekunder + Toggle Canvas/List */}
      <Tabs
        value={mainTab}
        onValueChange={(v) => setMainTab(v as 'tariffs' | 'categories')}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="h-auto max-w-full flex-wrap rounded-2xl sm:rounded-full">
            <TabsTrigger value="tariffs" className="rounded-full gap-1.5 whitespace-normal">
              <Layers className="size-3.5 shrink-0" />
              {t('reference.tabSections')}
            </TabsTrigger>
            <TabsTrigger value="categories" className="rounded-full gap-1.5 whitespace-normal">
              <Tag className="size-3.5 shrink-0" />
              {t('reference.tabCategories')} ({categories.length})
            </TabsTrigger>
          </TabsList>

          {mainTab === 'tariffs' && (
            <div
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-2xs"
              role="group"
              aria-label="Tariff Menu View Mode"
            >
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'canvas' ? 'default' : 'ghost'}
                className="h-7 rounded-full px-3 text-xs gap-1.5"
                onClick={() => setViewMode('canvas')}
                data-testid="tariff-view-canvas"
              >
                <LayoutGrid className="size-3.5" />
                {t('reference.catalog.canvasView')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'list' ? 'default' : 'ghost'}
                className="h-7 rounded-full px-3 text-xs gap-1.5"
                onClick={() => setViewMode('list')}
                data-testid="tariff-view-list"
              >
                <List className="size-3.5" />
                {t('reference.catalog.listView')}
              </Button>
            </div>
          )}
        </div>

        <TabsContent value="tariffs" className="mt-4 space-y-5">
          {viewMode === 'canvas' ? (
            <TariffCanvasView
              items={rows}
              canManage={canManage}
              canSeeFee={canSeeFee}
              onAddItem={(sec) => openCreate(sec)}
              onEditItem={openEdit}
              onOpenPrices={(item) => navigate(`/reference/catalog/${item.id}/prices`)}
              onDownloadQuotation={() => void downloadQuotation()}
              quotationBusy={quotationBusy}
            />
          ) : (
            <>
              {/* Bar Filter Bagian Quotation, Pencarian & Kategori */}
          <div className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={sectionFilter === 'all' ? 'default' : 'outline'}
                className="h-8 rounded-full px-3.5 text-xs"
                onClick={() => setSectionFilter('all')}
              >
                {t('reference.catalog.allSections')} ({rows.length})
              </Button>
              {QUOTATION_SECTIONS.map((sec) => (
                <Button
                  key={sec}
                  type="button"
                  size="sm"
                  variant={sectionFilter === sec ? 'default' : 'outline'}
                  className="h-8 rounded-full px-3.5 text-xs"
                  onClick={() => setSectionFilter(sec)}
                >
                  {t(`reference.catalog.sectionsShort.${sec}`)} ({groupedBySection[sec].length})
                </Button>
              ))}
            </div>

            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-3 flex-1">
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
                  <Input
                    className="pl-9 rounded-full"
                    placeholder={t('common.search')}
                    aria-label={t('common.search')}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger
                    className="w-full sm:w-56 rounded-full"
                    aria-label={t('reference.catalog.category')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('reference.catalog.allCategories')}</SelectItem>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={activeOnly} onCheckedChange={(v) => setActiveOnly(v === true)} />
                  {t('reference.catalog.activeOnly')}
                </label>
              </div>

              {!isLoading && !isError && (
                <div className="text-xs text-muted-foreground tabular-nums">
                  {t('common.total', { count: filteredRowsCount })}
                </div>
              )}
            </div>
          </div>

          {/* Daftar Item Tarif Dikelompokkan per Bagian Quotation (I, II, III) */}
          {!isLoading && !isError && filteredRowsCount === 0 ? (
            <div className="rounded-2xl border border-border bg-card py-12 text-center text-sm text-muted-foreground shadow-2xs">
              {t('reference.catalog.noItems')}
            </div>
          ) : (
            <div className="space-y-5">
              {(isLoading || isError ? QUOTATION_SECTIONS.slice(0, 1) : visibleSections).map(
                (sec) => (
                  <Card key={sec} className="rounded-2xl shadow-2xs overflow-hidden">
                    <CardHeader className="border-b border-border/70 bg-muted/30 py-3 px-4 sm:px-5 flex flex-row items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Badge variant="default" className="font-mono text-xs shrink-0">
                          {sec}
                        </Badge>
                        <CardTitle className="text-sm font-semibold truncate">
                          {t(`reference.catalog.sections.${sec}`)}
                        </CardTitle>
                      </div>
                      <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                        {groupedBySection[sec].length}
                      </span>
                    </CardHeader>
                    <CardContent className="p-0">
                      <ResponsiveTable<ServiceItem>
                        rows={groupedBySection[sec]}
                        rowKey={(item) => item.id}
                        columns={columns}
                        actions={actions}
                        isLoading={isLoading}
                        isError={isError}
                        onRetry={() => void refetch()}
                        emptyText={t('reference.catalog.noItems')}
                      />
                    </CardContent>
                  </Card>
                ),
              )}
            </div>
          )}
            </>
          )}
        </TabsContent>

        <TabsContent value="categories" className="mt-4">
          <ResponsiveTable<InvoiceLineCategory>
            rows={categories}
            rowKey={(cat) => cat.id}
            columns={categoryColumns}
            actions={categoryActions}
            isLoading={catLoading}
            isError={catError}
            onRetry={() => void refetchCategories()}
            emptyText={t('reference.noRows')}
          />
        </TabsContent>
      </Tabs>

      {/* Modal Tambah / Edit Item Tarif */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('reference.catalog.editItem') : t('reference.catalog.addItem')}
            </DialogTitle>
            <DialogDescription>{t('reference.catalog.subtitle')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="item-section">{t('reference.catalog.sectionLabel')} *</Label>
                <Select
                  value={form.quotationSection}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, quotationSection: v as QuotationSection }))
                  }
                >
                  <SelectTrigger id="item-section" aria-invalid={!!fieldErrors.quotationSection}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUOTATION_SECTIONS.map((sec) => (
                      <SelectItem key={sec} value={sec}>
                        {t(`reference.catalog.sectionsShort.${sec}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError message={fieldErrors.quotationSection} />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="item-category">{t('reference.catalog.category')} *</Label>
                <Select
                  value={form.categoryId || undefined}
                  onValueChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}
                >
                  <SelectTrigger id="item-category" aria-invalid={!!fieldErrors.categoryId}>
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError message={fieldErrors.categoryId} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="item-code">{t('reference.catalog.code')} *</Label>
                <Input
                  id="item-code"
                  required
                  maxLength={50}
                  readOnly={!!editing}
                  className={editing ? 'bg-muted font-mono' : 'font-mono'}
                  aria-invalid={!!fieldErrors.code}
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                />
                {editing && (
                  <p className="text-xs text-muted-foreground">
                    {t('reference.catalog.codeLocked')}
                  </p>
                )}
                <FieldError message={fieldErrors.code} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="item-unit">{t('reference.catalog.unit')}</Label>
                <Input
                  id="item-unit"
                  maxLength={50}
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
                id="item-name"
                required
                maxLength={255}
                aria-invalid={!!fieldErrors.name}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <FieldError message={fieldErrors.name} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="item-pricing-type">
                {t('reference.catalog.pricingTypeLabel')} *
              </Label>
              <Select
                value={form.pricingType}
                disabled={typeLocked}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, pricingType: v as ServicePricingType }))
                }
              >
                <SelectTrigger
                  id="item-pricing-type"
                  aria-invalid={!!fieldErrors.pricingType}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRICING_TYPES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {t(`reference.catalog.pricingType.${p}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {typeLocked && (
                <p className="text-xs text-muted-foreground">
                  {t('reference.catalog.pricingTypeLocked')}
                </p>
              )}
              <FieldError message={fieldErrors.pricingType} />
            </div>

            {costPlus && (
              <div className="grid gap-2">
                <Label htmlFor="item-default-fee">
                  {t('reference.catalog.defaultFee')}
                  {feeIsHidden ? '' : ' *'}
                </Label>
                <Input
                  id="item-default-fee"
                  type="number"
                  required={!feeIsHidden}
                  min={0}
                  max={999.99}
                  step="0.01"
                  inputMode="decimal"
                  aria-invalid={!!fieldErrors.defaultFeePct}
                  value={form.defaultFeePct}
                  onChange={(e) => setForm((f) => ({ ...f, defaultFeePct: e.target.value }))}
                />
                {feeIsHidden && (
                  <p className="text-xs text-muted-foreground">
                    {t('reference.catalog.defaultFeeKeep')}
                  </p>
                )}
                <FieldError message={fieldErrors.defaultFeePct} />
              </div>
            )}

            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={form.isActive}
                onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v === true }))}
              />
              {t('common.active')}
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setDialogOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                className="rounded-full"
                disabled={
                  save.isPending || !form.categoryId || !form.name.trim() || !form.code.trim()
                }
              >
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Item */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('reference.catalog.confirmDeleteItemBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t('common.cancel')}</AlertDialogCancel>
              <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modal Tambah / Edit Kategori Baris Invoice */}
      <Dialog open={catDialogOpen} onOpenChange={setCatDialogOpen} dirty={catDirty}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {catEditing ? t('common.edit') : t('common.add')} —{' '}
              {t('reference.invoiceLineCategories')}
            </DialogTitle>
            <DialogDescription>{t('reference.invoiceLineCategories')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              saveCategory.mutate()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="cat-name">{t('common.name')} *</Label>
              <Input
                id="cat-name"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setCatDialogOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                className="rounded-full"
                disabled={saveCategory.isPending || !catName.trim()}
              >
                {saveCategory.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Kategori */}
      <AlertDialog open={!!catDeleteTarget} onOpenChange={(o) => !o && setCatDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('reference.confirmDeleteCategoryBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => catDeleteTarget && removeCategory.mutate(catDeleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
