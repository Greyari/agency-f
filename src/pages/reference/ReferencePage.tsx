/**
 * ============================================================================
 * @file ReferencePage.tsx
 * @description Halaman generik CRUD data referensi (`vessels`, `invoice-line-categories`)
 *              berbasis konfigurasi `TABLES` dengan pencarian, `<ResponsiveTable>`,
 *              modal tambah/ubah, dan dialog konfirmasi hapus. Untuk `vessels`,
 *              mendukung metrik teknis maritim (`grt_numeric`, `loa_meters`,
 *              `trade_type`, `ex_vessel_name`).
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Resolusi Konfigurasi: Membaca parameter rute `:table` untuk menentukan judul,
 *    daftar field/kolom, status aktif, serta kapabilitas izin tambah/kelola.
 * 2. Pengambilan & Mutasi Data: Memuat daftar via `GET /{table}` dan menyimpan
 *    atau menghapus baris melalui mutasi TanStack Query + invalidasi `job-orders`.
 * 3. Render UI: Menampilkan header pill action, bar pencarian `rounded-2xl`,
 *    `<ResponsiveTable>` (tabel desktop + kartu mobile), dan dialog form/hapus.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { clientLookup } from '@/lib/lookups'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { ReferenceRow } from '@/types'
import PageHeader from '@/components/PageHeader'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import { SearchableSelect } from '@/components/ui/searchable-select'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONFIGURASI TABEL (TYPES & CONSTANTS)
// ============================================================================

/**
 * Deskriptor satu kolom dan input form untuk tabel referensi.
 */
type FieldDef = {
  /** Key payload API (camelCase) */
  key: string
  /** Nama atribut baris respons API (snake_case) */
  column: string
  /** Key terjemahan label kolom/field */
  labelKey: string
  /** Tipe input form (default: text) */
  type?: 'text' | 'number' | 'textarea' | 'select' | 'client'
  /** Opsi pilihan jika `type === 'select'` */
  options?: { value: string; labelKey: string }[]
  /** Nilai bawaan saat membuat rekaman baru */
  defaultValue?: string
  /** Penanda wajib isi */
  required?: boolean
  /** Atribut `step` untuk input numerik */
  step?: string
  /** Atribut `min` untuk input numerik */
  min?: string
}

const activeClientLookup = clientLookup(true)

/**
 * Konfigurasi tabel referensi yang didukung halaman ini (`config/permissions.php`):
 * - `vessels`: punya status `is_active`, metrik teknis maritim, dan soft delete.
 * - `invoice-line-categories`: tanpa `is_active` dan hapus permanen.
 */
const TABLES: Record<
  string,
  {
    titleKey: string
    fields: FieldDef[]
    hasActive: boolean
    createCapability: string
    manageCapability: string
    deleteBodyKey: string
  }
> = {
  vessels: {
    titleKey: 'reference.vessels',
    hasActive: true,
    createCapability: 'vessels.create',
    manageCapability: 'vessels.manage',
    deleteBodyKey: 'common.confirmDeleteBody',
    fields: [
      { key: 'name', column: 'name', labelKey: 'common.name', required: true },
      { key: 'flag', column: 'flag', labelKey: 'reference.flag' },
      { key: 'grt', column: 'grt', labelKey: 'reference.grt' },
      {
        key: 'grtNumeric',
        column: 'grt_numeric',
        labelKey: 'reference.grtNumeric',
        type: 'number',
        step: '0.01',
        min: '0',
      },
      {
        key: 'loaMeters',
        column: 'loa_meters',
        labelKey: 'reference.loaMeters',
        type: 'number',
        step: '0.01',
        min: '0',
      },
      {
        key: 'tradeType',
        column: 'trade_type',
        labelKey: 'reference.tradeType',
        type: 'select',
        defaultValue: 'foreign',
        options: [
          { value: 'foreign', labelKey: 'reference.tradeTypes.foreign' },
          { value: 'domestic', labelKey: 'reference.tradeTypes.domestic' },
        ],
      },
      { key: 'exVesselName', column: 'ex_vessel_name', labelKey: 'reference.exVesselName' },
      {
        key: 'defaultClientId',
        column: 'default_client_id',
        labelKey: 'reference.defaultClient',
        type: 'client',
      },
    ],
  },
  'invoice-line-categories': {
    titleKey: 'reference.invoiceLineCategories',
    hasActive: false,
    createCapability: 'categories.manage',
    manageCapability: 'categories.manage',
    deleteBodyKey: 'reference.confirmDeleteCategoryBody',
    fields: [{ key: 'name', column: 'name', labelKey: 'common.name', required: true }],
  },
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman CRUD tabel data referensi dinamis sesuai parameter URL `:table`.
 */
export default function ReferencePage() {
  // --- A. State, Konfigurasi & Hak Akses ---
  const { t } = useTranslation()
  const { table = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const config = TABLES[table]
  // useCan('') selalu mengembalikan false sehingga hook tetap dipanggil secara konsisten.
  const canAdd = useCan(config?.createCapability ?? '')
  const canManage = useCan(config?.manageCapability ?? '')

  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ReferenceRow | null>(null)
  const [form, setForm] = useState<Record<string, string | boolean>>({})
  const [deleteTarget, setDeleteTarget] = useState<ReferenceRow | null>(null)
  const dirty = useDirty(dialogOpen, form)

  // --- B. Query & Mutasi API ---
  // [Tahap 1] Muat baris referensi dari endpoint tabel aktif
  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: [table, { search }],
    enabled: !!config,
    queryFn: async () =>
      (
        await api.get<{ data: ReferenceRow[] }>(`/${table}`, {
          params: { search: search || undefined },
        })
      ).data.data,
  })

  const emptyForm = useMemo(() => {
    const f: Record<string, string | boolean> = config?.hasActive ? { isActive: true } : {}
    config?.fields.forEach((field) => {
      f[field.key] = field.defaultValue ?? ''
    })
    return f
  }, [config])

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: [table] })
    // Perubahan nama/metrik kapal ikut disalin atau dipakai oleh job order & tarif terkait.
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
  }

  // [Tahap 2] Simpan pembuatan atau pembaruan baris referensi
  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = { ...form }
      if ('defaultClientId' in payload && payload.defaultClientId === '') {
        payload.defaultClientId = null
      }
      return editing
        ? api.put(`/${table}/${editing.id}`, payload)
        : api.post(`/${table}`, payload)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDialogOpen(false)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  // [Tahap 3] Hapus baris referensi setelah konfirmasi
  const destroy = useMutation({
    mutationFn: (row: ReferenceRow) => api.delete(`/${table}/${row.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  if (!config) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        {t('reference.unknownTable')}
      </div>
    )
  }

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setDialogOpen(true)
  }

  const openEdit = (row: ReferenceRow) => {
    setEditing(row)
    const f: Record<string, string | boolean> = config.hasActive ? { isActive: row.is_active } : {}
    config.fields.forEach((field) => {
      const raw = row[field.column]
      f[field.key] = raw === null || raw === undefined ? (field.defaultValue ?? '') : String(raw)
    })
    setForm(f)
    setDialogOpen(true)
  }

  // Susun kolom & aksi untuk ResponsiveTable
  const columns: TableColumn<ReferenceRow>[] = [
    ...config.fields.map(
      (f, idx): TableColumn<ReferenceRow> => ({
        key: f.key,
        header: t(f.labelKey),
        align: f.type === 'number' ? 'right' : 'left',
        render: (row) => {
          if (f.type === 'client') {
            const client = row.default_client as { id: string; name: string } | null | undefined
            return client ? (
              <span className="font-medium text-foreground">{client.name}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )
          }
          const raw = row[f.column]
          if (f.type === 'select' && f.options) {
            const opt = f.options.find((o) => o.value === raw)
            const text = opt ? t(opt.labelKey) : String(raw ?? '—')
            return <Badge variant="outline">{text}</Badge>
          }
          const val = raw === null || raw === undefined || raw === '' ? '—' : String(raw)
          if (idx === 0 && table === 'vessels') {
            return (
              <Link
                to={`/reference/vessels/${row.id}`}
                onClick={(e) => e.stopPropagation()}
                className="font-semibold text-foreground underline-offset-2 hover:underline"
              >
                {val}
              </Link>
            )
          }
          if (idx === 0) return <span className="font-medium">{val}</span>
          if (f.type === 'number') return <span className="font-mono text-xs tabular-nums">{val}</span>
          return val
        },
      }),
    ),
    ...(config.hasActive
      ? [
          {
            key: 'status',
            header: t('common.status'),
            render: (row: ReferenceRow) => (
              <Badge variant={row.is_active ? 'secondary' : 'outline'}>
                {row.is_active ? t('common.active') : t('common.inactive')}
              </Badge>
            ),
          } satisfies TableColumn<ReferenceRow>,
        ]
      : []),
  ]

  const actions: RowAction<ReferenceRow>[] = [
    ...(table === 'vessels'
      ? [
          {
            key: 'history',
            label: t('reference.vesselDetail'),
            icon: Eye,
            onClick: (row: ReferenceRow) => navigate(`/reference/vessels/${row.id}`),
          } satisfies RowAction<ReferenceRow>,
        ]
      : []),
    ...(canManage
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
      : []),
  ]

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-5">
      {/* Header Halaman */}
      <PageHeader
        breadcrumbs={[{ label: t(config.titleKey) }]}
        title={t(config.titleKey)}
        subtitle={t('common.total', { count: rows.length })}
        actions={
          canAdd ? (
            <Button
              size="sm"
              className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
              onClick={openCreate}
            >
              <Plus className="size-4" />
              {t('common.add')}
            </Button>
          ) : undefined
        }
      />

      {/* Bar Pencarian */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs">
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
        <div className="text-xs text-muted-foreground tabular-nums">
          {t('common.total', { count: rows.length })}
        </div>
      </div>

      {/* Tabel Data Responsif */}
      <ResponsiveTable<ReferenceRow>
        rows={rows}
        rowKey={(row) => row.id}
        columns={columns}
        actions={actions}
        onRowClick={table === 'vessels' ? (row) => navigate(`/reference/vessels/${row.id}`) : undefined}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        emptyText={t('reference.noRows')}
      />

      {/* Modal Tambah / Edit Data Referensi */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('common.edit') : t('common.add')} — {t(config.titleKey)}
            </DialogTitle>
            <DialogDescription>{t(config.titleKey)}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            {config.fields.map((f) => {
              const spanFull =
                f.key === 'name' ||
                f.key === 'exVesselName' ||
                f.key === 'defaultClientId' ||
                f.type === 'textarea'
              return (
                <div key={f.key} className={`grid gap-2 ${spanFull ? 'sm:col-span-2' : ''}`}>
                  <Label htmlFor={`ref-${f.key}`}>
                    {t(f.labelKey)}
                    {f.required ? ' *' : ''}
                  </Label>
                  {f.type === 'client' ? (
                    <SearchableSelect
                      {...activeClientLookup}
                      aria-label={t(f.labelKey)}
                      placeholder={t('reference.defaultClientPlaceholder')}
                      clearable
                      value={(form[f.key] as string) || null}
                      onChange={(v) => setForm((prev) => ({ ...prev, [f.key]: v ?? '' }))}
                    />
                  ) : f.type === 'select' && f.options ? (
                    <Select
                      value={(form[f.key] as string) || undefined}
                      onValueChange={(v) => setForm((prev) => ({ ...prev, [f.key]: v }))}
                    >
                      <SelectTrigger id={`ref-${f.key}`}>
                        <SelectValue placeholder="—" />
                      </SelectTrigger>
                      <SelectContent>
                        {f.options.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {t(o.labelKey)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : f.type === 'textarea' ? (
                    <Textarea
                      id={`ref-${f.key}`}
                      rows={4}
                      value={(form[f.key] as string) ?? ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    />
                  ) : (
                    <Input
                      id={`ref-${f.key}`}
                      type={f.type === 'number' ? 'number' : 'text'}
                      step={f.step}
                      min={f.min}
                      inputMode={f.type === 'number' ? 'decimal' : undefined}
                      required={f.required}
                      value={(form[f.key] as string) ?? ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    />
                  )}
                </div>
              )
            })}
            {config.hasActive && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <Checkbox
                  checked={form.isActive === true}
                  onCheckedChange={(v) => setForm((prev) => ({ ...prev, isActive: v === true }))}
                />
                {t('common.active')}
              </label>
            )}
            <DialogFooter className="sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setDialogOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" className="rounded-full" disabled={save.isPending}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t(config.deleteBodyKey)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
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
