/**
 * ============================================================================
 * @file RolesPage.tsx
 * @description Halaman matriks hak akses kapabilitas per peran (Admin, Ops,
 *              Finance, PR). Peran bersifat tetap; Administrator dapat mengatur
 *              kapabilitas tiap peran non-terkunci sementara peran Admin dan baris
 *              administrasi selalu terkunci oleh server.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Pengambilan Data: Memuat matriks izin dari `GET /admin/permissions`.
 * 2. Pengelolaan Draft: Menyimpan sel yang diubah di state lokal `draft` agar
 *    status `dirty` terdeteksi dan bisa dibuang (`Discard`) atau disimpan (`PUT`).
 * 3. Render Responsif: Tabel matriks penuh pada desktop (`md:block`) dan kartu
 *    berkelompok pada mobile (`md:hidden`) agar checkbox mudah diklik tanpa geser.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Lock } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { useIsMobile } from '@/hooks/use-mobile'
import type { PermissionMatrix, Role } from '@/types'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

// ============================================================================
// 1. DEFINISI TIPE DATA (TYPES)
// ============================================================================

type Grants = Record<string, Role[]>

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman pengaturan matriks kapabilitas tiap peran.
 */
export default function RolesPage() {
  // --- A. State, Query & Draft Matriks ---
  const { t } = useTranslation()
  const qc = useQueryClient()
  const isMobile = useIsMobile()

  // [Tahap 1] Muat matriks kapabilitas dan daftar peran dari API
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['permission-matrix'],
    queryFn: async () => (await api.get<PermissionMatrix>('/admin/permissions')).data,
  })

  // `draft` hanya menyimpan sel yang disentuh pengguna; sisanya membaca nilai dari server.
  const [draft, setDraft] = useState<Grants>({})
  const grants = useMemo<Grants>(() => {
    const merged: Grants = {}
    for (const c of data?.capabilities ?? []) merged[c.key] = draft[c.key] ?? c.roles
    return merged
  }, [data, draft])

  const dirty = useMemo(
    () =>
      Object.keys(draft).some((key) => {
        const saved = data?.capabilities.find((c) => c.key === key)?.roles ?? []
        return draft[key].length !== saved.length || draft[key].some((r) => !saved.includes(r))
      }),
    [draft, data],
  )

  // [Tahap 2] Handler perubahan checkbox & simpan ke API
  const toggle = (key: string, role: Role, on: boolean) =>
    setDraft((d) => {
      const current = d[key] ?? data?.capabilities.find((c) => c.key === key)?.roles ?? []
      const next = on ? [...new Set([...current, role])] : current.filter((r) => r !== role)
      return { ...d, [key]: next }
    })

  const save = useMutation({
    mutationFn: async () =>
      (await api.put<PermissionMatrix>('/admin/permissions', { permissions: grants })).data,
    onSuccess: (saved) => {
      qc.setQueryData(['permission-matrix'], saved)
      setDraft({})
      void qc.invalidateQueries({ queryKey: ['me'] })
      toast.success(t('roles.saved'))
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const groups = useMemo(() => {
    const byGroup = new Map<string, NonNullable<typeof data>['capabilities']>()
    for (const c of data?.capabilities ?? []) {
      byGroup.set(c.group, [...(byGroup.get(c.group) ?? []), c])
    }
    return [...byGroup.entries()]
  }, [data])

  // --- B. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-5">
      {/* Header Halaman & Tombol Discard / Save */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('roles.title')}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{t('roles.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-full px-4"
            disabled={!dirty || save.isPending}
            onClick={() => setDraft({})}
          >
            {t('roles.discard')}
          </Button>
          <Button
            size="sm"
            className="h-9 rounded-full px-4 shadow-2xs"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </div>

      {isLoading && <Skeleton className="h-64 w-full rounded-2xl" />}
      {isError && <QueryError onRetry={() => void refetch()} />}

      {data && (
        <div data-testid="permission-matrix">
          {/* Desktop Matriks Tabel */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-border bg-card shadow-2xs">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="w-full text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('roles.capability')}
                  </TableHead>
                  {data.roles.map((r) => (
                    <TableHead
                      key={r}
                      className="text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      {r}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map(([group, capabilities]) => (
                  <GroupRows
                    key={group}
                    group={group}
                    capabilities={capabilities}
                    roles={data.roles}
                    grants={grants}
                    attachTestId={!isMobile}
                    onToggle={toggle}
                  />
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Kartu Berkelompok per Kapabilitas */}
          <div className="space-y-4 md:hidden">
            {groups.map(([group, capabilities]) => (
              <div key={group} className="space-y-2.5">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t(`roles.group.${group}`, { defaultValue: group })}
                </h2>
                {capabilities.map((c) => (
                  <div
                    key={c.key}
                    data-testid={isMobile ? `cap-${c.key}` : undefined}
                    className="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-sm font-medium">
                        {t(`roles.cap.${c.key}`, { defaultValue: c.label })}
                        {c.locked && (
                          <span
                            title={t('roles.lockedHelp')}
                            className="inline-flex items-center text-muted-foreground"
                          >
                            <Lock className="size-3.5" aria-label={t('roles.lockedHelp')} />
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">{c.key}</div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border/60">
                      {data.roles.map((role) => {
                        const checked = role === 'Admin' || (grants[c.key] ?? []).includes(role)
                        const disabled = role === 'Admin' || c.locked
                        return (
                          <label
                            key={role}
                            className="flex items-center justify-between rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-xs font-medium"
                          >
                            <span>{role}</span>
                            <Checkbox
                              aria-label={`${c.key} — ${role}`}
                              checked={checked}
                              disabled={disabled}
                              onCheckedChange={(v) => toggle(c.key, role, v === true)}
                            />
                          </label>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ============================================================================
// 3. KOMPONEN PENDUKUNG (SUB-COMPONENTS)
// ============================================================================

/**
 * Baris kelompok kapabilitas untuk tampilan tabel desktop.
 */
function GroupRows({
  group,
  capabilities,
  roles,
  grants,
  attachTestId,
  onToggle,
}: {
  group: string
  capabilities: PermissionMatrix['capabilities']
  roles: Role[]
  grants: Grants
  attachTestId: boolean
  onToggle: (key: string, role: Role, on: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <TableRow className="bg-muted/40 hover:bg-muted/40">
        <TableCell
          colSpan={roles.length + 1}
          className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          {t(`roles.group.${group}`, { defaultValue: group })}
        </TableCell>
      </TableRow>
      {capabilities.map((c) => (
        <TableRow key={c.key} data-testid={attachTestId ? `cap-${c.key}` : undefined}>
          <TableCell>
            <div className="flex items-center gap-2 font-medium">
              {t(`roles.cap.${c.key}`, { defaultValue: c.label })}
              {c.locked && (
                <span
                  title={t('roles.lockedHelp')}
                  className="inline-flex items-center text-muted-foreground"
                >
                  <Lock className="size-3.5" aria-label={t('roles.lockedHelp')} />
                </span>
              )}
            </div>
            <div className="font-mono text-[11px] text-muted-foreground">{c.key}</div>
          </TableCell>
          {roles.map((role) => {
            const checked = role === 'Admin' || (grants[c.key] ?? []).includes(role)
            const disabled = role === 'Admin' || c.locked
            return (
              <TableCell key={role} className="text-center">
                <Checkbox
                  aria-label={`${c.key} — ${role}`}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={(v) => onToggle(c.key, role, v === true)}
                />
              </TableCell>
            )
          })}
        </TableRow>
      ))}
    </>
  )
}
