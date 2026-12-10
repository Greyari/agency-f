/**
 * ============================================================================
 * @file CrewRosterTab.tsx
 * @description Tab manajemen daftar kru kapal (Call Crew Roster) untuk satu
 *              Job Order (`GET/POST /job-orders/{id}/crew`, `PUT/DELETE
 *              /job-order-crew/{crew}`), mendukung tambah satuan, tambah massal
 *              (paste multi-baris), sunting, hapus, dan tabel responsif.
 *
 * ALUR KERJA (CREW ROSTER FLOW):
 * 1. Memuat daftar kru terdaftar pada Job Order via `GET /job-orders/{id}/crew`.
 * 2. Menyediakan dialog Tambah/Ubah kru satuan serta dialog Bulk Add untuk
 *    menempel daftar nama kru sekaligus dalam satu permintaan.
 * 3. Merender `<ResponsiveTable>` (tabel penuh di desktop, kartu di mobile)
 *    beserta konfirmasi hapus `<AlertDialog>`.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ListPlus, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useCan } from '@/store/auth'
import type { JobOrder, JobOrderCrew, JobOrderCrewRoleType } from '@/types'
import ResponsiveTable, {
  type RowAction,
  type TableColumn,
} from '@/components/ResponsiveTable'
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
import { QueryError } from '@/components/ui/query-error'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & ROLE HELPERS)
// ============================================================================

const CREW_ROLES: JobOrderCrewRoleType[] = ['on_signer', 'off_signer', 'visitor', 'other']

type CrewForm = {
  name: string
  roleType: JobOrderCrewRoleType
  nationality: string
  passportNo: string
  notes: string
}

const emptyCrewForm: CrewForm = {
  name: '',
  roleType: 'on_signer',
  nationality: '',
  passportNo: '',
  notes: '',
}

const roleI18nKey: Record<JobOrderCrewRoleType, string> = {
  on_signer: 'board.roleOnSigner',
  off_signer: 'board.roleOffSigner',
  visitor: 'board.roleVisitor',
  other: 'board.roleOther',
}

/** Mem-parsing teks multi-baris (`Nama` atau `Nama, Kebangsaan, Paspor`) menjadi entri kru. */
function parseBulkLines(raw: string, roleType: JobOrderCrewRoleType) {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[,\t;]+/).map((p) => p.trim())
      return {
        name: parts[0] ?? '',
        roleType,
        nationality: parts[1] || null,
        passportNo: parts[2] || null,
      }
    })
    .filter((entry) => entry.name.length > 0)
}

// ============================================================================
// 2. KOMPONEN UTAMA (CREW ROSTER TAB)
// ============================================================================

/**
 * Panel daftar kru kapal yang terhubung ke satu Job Order agar dapat dipilih
 * secara massal saat membuat baris tagihan pada Live Billing Sheet.
 */
export default function CrewRosterTab({
  jobOrder,
}: {
  jobOrder: Pick<JobOrder, 'id' | 'vessel_name' | 'status'>
}) {
  // --- A. State, Kapabilitas & Query Crew ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const qc = useQueryClient()
  const canEdit = useCan('jobitems.create') && jobOrder.status !== 'lost'

  const [singleOpen, setSingleOpen] = useState(false)
  const [editing, setEditing] = useState<JobOrderCrew | null>(null)
  const [form, setForm] = useState<CrewForm>(emptyCrewForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkText, setBulkText] = useState('')
  const [bulkRole, setBulkRole] = useState<JobOrderCrewRoleType>('on_signer')

  const [deleteTarget, setDeleteTarget] = useState<JobOrderCrew | null>(null)

  // [Tahap 1] Muat daftar kru Job Order dari server
  const { data: crew = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['job-order-crew', jobOrder.id],
    queryFn: async () =>
      (await api.get<{ data: JobOrderCrew[] }>(`/job-orders/${jobOrder.id}/crew`)).data.data,
  })

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['job-order-crew', jobOrder.id] })
  }

  const parsedBulk = useMemo(() => parseBulkLines(bulkText, bulkRole), [bulkText, bulkRole])

  // --- B. Mutasi Tambah, Bulk Add, Sunting & Hapus ---
  // [Tahap 2] Simpan kru satuan (baru atau sunting)
  const saveSingle = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name.trim(),
        roleType: form.roleType,
        nationality: form.nationality.trim() || null,
        passportNo: form.passportNo.trim() || null,
        notes: form.notes.trim() || null,
      }
      return editing
        ? api.put(`/job-order-crew/${editing.id}`, payload)
        : api.post(`/job-orders/${jobOrder.id}/crew`, payload)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setSingleOpen(false)
      setEditing(null)
      setForm(emptyCrewForm)
      setFieldErrors({})
      invalidate()
    },
    onError: (e) => {
      setFieldErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  // [Tahap 3] Simpan banyak kru sekaligus dalam 1 permintaan
  const saveBulk = useMutation({
    mutationFn: () =>
      api.post(`/job-orders/${jobOrder.id}/crew`, {
        crew: parsedBulk,
      }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      setBulkOpen(false)
      setBulkText('')
      invalidate()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  // [Tahap 4] Hapus kru terpilih
  const remove = useMutation({
    mutationFn: (member: JobOrderCrew) => api.delete(`/job-order-crew/${member.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      invalidate()
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, t('common.error')))
      setDeleteTarget(null)
    },
  })

  const openAddSingle = () => {
    setEditing(null)
    setForm(emptyCrewForm)
    setFieldErrors({})
    setSingleOpen(true)
  }

  const openEditSingle = (member: JobOrderCrew) => {
    setEditing(member)
    setForm({
      name: member.name,
      roleType: member.role_type,
      nationality: member.nationality ?? '',
      passportNo: member.passport_no ?? '',
      notes: member.notes ?? '',
    })
    setFieldErrors({})
    setSingleOpen(true)
  }

  // --- C. Definisi Kolom & Aksi ResponsiveTable ---
  const columns: TableColumn<JobOrderCrew>[] = [
    {
      key: 'name',
      header: t('common.name'),
      render: (m) => <span className="font-medium text-foreground">{m.name}</span>,
      title: (m) => m.name,
    },
    {
      key: 'role',
      header: t('board.crewRoleType'),
      className: 'w-32',
      render: (m) => (
        <Badge variant="outline" className="rounded-full text-xs">
          {t(roleI18nKey[m.role_type])}
        </Badge>
      ),
    },
    {
      key: 'nationality',
      header: isId ? 'Kebangsaan' : 'Nationality',
      render: (m) => <span className="text-muted-foreground">{m.nationality ?? '—'}</span>,
    },
    {
      key: 'passport',
      header: isId ? 'No. Paspor' : 'Passport No.',
      render: (m) => (
        <span className="font-mono text-xs text-muted-foreground">
          {m.passport_no ?? '—'}
        </span>
      ),
    },
    {
      key: 'notes',
      header: t('common.notes'),
      render: (m) => (
        <span className="line-clamp-1 text-xs text-muted-foreground">{m.notes ?? '—'}</span>
      ),
    },
  ]

  const actions: RowAction<JobOrderCrew>[] = [
    {
      key: 'edit',
      label: t('common.edit'),
      icon: Pencil,
      hidden: () => !canEdit,
      onClick: openEditSingle,
    },
    {
      key: 'delete',
      label: t('common.delete'),
      icon: Trash2,
      destructive: true,
      hidden: () => !canEdit,
      onClick: (m) => setDeleteTarget(m),
    },
  ]

  // --- D. Render Tab Crew Roster ---
  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs"
      aria-labelledby="crew-roster-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="size-4 text-foreground" />
            <h2 id="crew-roster-title" className="text-lg font-bold tracking-tight">
              {t('board.crewRoster')}
            </h2>
            <Badge variant="secondary" className="rounded-full font-mono text-xs">
              {crew.length}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {isId
              ? 'Catat nama kru sekali untuk kapal ini, lalu centang banyak kru saat menambah item tagihan.'
              : 'Record crew once for this vessel call, then multi-select them on Live Billing Sheet items.'}
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3.5 text-xs font-semibold"
              onClick={() => setBulkOpen(true)}
            >
              <ListPlus className="mr-1.5 size-4" />
              {t('board.bulkAddCrew')}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
              onClick={openAddSingle}
            >
              <Plus className="mr-1.5 size-4" />
              {t('board.addCrew')}
            </Button>
          </div>
        )}
      </div>

      {isError && !isLoading ? (
        <QueryError onRetry={() => void refetch()} />
      ) : (
        <ResponsiveTable<JobOrderCrew>
          rows={crew}
          rowKey={(m) => m.id}
          columns={columns}
          actions={actions}
          isLoading={isLoading}
          emptyText={
            isId
              ? 'Belum ada data kru untuk panggilan kapal ini.'
              : 'No crew recorded for this vessel call yet.'
          }
        />
      )}

      {/* Modal Tambah / Ubah Kru Satuan */}
      <Dialog open={singleOpen} onOpenChange={setSingleOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? isId
                  ? 'Ubah Data Kru'
                  : 'Edit Crew Member'
                : t('board.addCrew')}
            </DialogTitle>
            <DialogDescription>{jobOrder.vessel_name}</DialogDescription>
          </DialogHeader>

          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              saveSingle.mutate()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="crew-name">{t('common.name')} *</Label>
              <Input
                id="crew-name"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <FieldError message={fieldErrors.name} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="crew-role">{t('board.crewRoleType')}</Label>
              <Select
                value={form.roleType}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, roleType: v as JobOrderCrewRoleType }))
                }
              >
                <SelectTrigger id="crew-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CREW_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {t(roleI18nKey[r])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="crew-nat">{isId ? 'Kebangsaan' : 'Nationality'}</Label>
                <Input
                  id="crew-nat"
                  placeholder="e.g. Indonesian"
                  value={form.nationality}
                  onChange={(e) => setForm((f) => ({ ...f, nationality: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="crew-passport">{isId ? 'No. Paspor' : 'Passport No.'}</Label>
                <Input
                  id="crew-passport"
                  value={form.passportNo}
                  onChange={(e) => setForm((f) => ({ ...f, passportNo: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="crew-notes">{t('common.notes')}</Label>
              <Textarea
                id="crew-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setSingleOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                disabled={!form.name.trim() || saveSingle.isPending}
              >
                {saveSingle.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Tambah Banyak Kru Sekaligus */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('board.bulkAddCrew')}</DialogTitle>
            <DialogDescription>
              {isId
                ? 'Tempel 1 nama kru per baris (opsional: Nama, Kebangsaan, No. Paspor).'
                : 'Paste 1 crew member per line (optional: Name, Nationality, Passport No.).'}
            </DialogDescription>
          </DialogHeader>

          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (parsedBulk.length > 0) saveBulk.mutate()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="bulk-role">{t('board.crewRoleType')}</Label>
              <Select
                value={bulkRole}
                onValueChange={(v) => setBulkRole(v as JobOrderCrewRoleType)}
              >
                <SelectTrigger id="bulk-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CREW_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {t(roleI18nKey[r])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="bulk-crew-lines">
                {isId ? 'Daftar Kru (1 per baris)' : 'Crew List (1 per line)'}
              </Label>
              <Textarea
                id="bulk-crew-lines"
                rows={6}
                placeholder={'Budi Santoso, Indonesian, A123456\nAhmad Fauzi, Indonesian, B654321'}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
              />
              <p className="text-xs text-muted-foreground tabular-nums">
                {isId
                  ? `${parsedBulk.length} kru terdeteksi.`
                  : `${parsedBulk.length} crew line(s) detected.`}
              </p>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => setBulkOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
                disabled={parsedBulk.length === 0 || saveBulk.isPending}
              >
                {saveBulk.isPending
                  ? t('common.saving')
                  : `${t('common.save')} (${parsedBulk.length})`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Kru */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleteTarget?.name}</span> —{' '}
              {t('common.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
