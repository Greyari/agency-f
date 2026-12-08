/**
 * ============================================================================
 * @file BatchDialog.tsx
 * @description Modal eksekusi aksi massal pengguna dalam dua tahap:
 *              1. Preview (`dry_run: true`) untuk menampilkan jumlah akun yang
 *                 akan berubah, dilewati, beserta alasan penolakannya.
 *              2. Eksekusi nyata (`dry_run: false`) dengan tampilan hasil,
 *                 kata sandi sementara (unduh CSV), atau daftar baris dilewati.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Saat `action` aktif, memuat pratinjau dampak dari `POST /users/batch`.
 * 2. Jika `action === 'set_role'`, memilih peran baru terlebih dahulu.
 * 3. Saat dikonfirmasi, menjalankan mutasi nyata dan melaporkan hasilnya ke `onDone`.
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Download, TriangleAlert } from 'lucide-react'
import { api } from '@/api/client'
import { saveCredentialsCsv } from '@/lib/download'
import { getErrorMessage } from '@/lib/errors'
import { ROLES, roleLabelKey } from '@/lib/roles'
import type { BatchAction, BatchResult, BatchResultRow } from '@/types'
import ResponsiveTable, { type TableColumn } from '@/components/ResponsiveTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

// ============================================================================
// 1. DEFINISI TIPE DATA (TYPES)
// ============================================================================

/**
 * Target pilihan aksi batch: daftar ID eksplisit atau seluruh hasil filter aktif.
 */
export type BatchSelection =
  | { ids: number[] }
  | { selection: { all: true; filters: Record<string, string> } }

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Dialog dua langkah aksi massal pengguna (pratinjau dry-run lalu konfirmasi eksekusi).
 */
export default function BatchDialog({
  action,
  selection,
  count,
  onClose,
  onDone,
}: {
  action: BatchAction | null
  selection: BatchSelection
  count: number
  onClose: () => void
  onDone: () => void
}) {
  // --- A. State & Pratinjau Dry-Run ---
  const { t } = useTranslation()
  const [role, setRole] = useState<string>('Ops')
  const [result, setResult] = useState<BatchResult | null>(null)

  const body = (dryRun: boolean) => ({
    action,
    ...selection,
    ...(action === 'set_role' ? { role } : {}),
    dry_run: dryRun,
  })

  // [Tahap 1] Muat pratinjau dampak sebenarnya dari API tanpa menulis ke database
  const preview = useQuery({
    queryKey: ['batch-preview', action, role, JSON.stringify(selection)],
    enabled: !!action && !result,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => (await api.post<BatchResult>('/users/batch', body(true))).data,
  })

  // [Tahap 2] Eksekusi perubahan massal setelah konfirmasi pengguna
  const run = useMutation({
    mutationFn: async () => (await api.post<BatchResult>('/users/batch', body(false))).data,
    onSuccess: (res) => {
      setResult(res)
      onDone()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const close = () => {
    setResult(null)
    setRole('Ops')
    onClose()
  }

  const shown = result ?? preview.data
  const reasons = Object.entries(
    (shown?.results ?? [])
      .filter((r) => r.status !== 'ok')
      .reduce<Record<string, number>>((acc, r) => {
        const key = r.reason ?? 'unknown'
        acc[key] = (acc[key] ?? 0) + 1
        return acc
      }, {}),
  )
  const passwords = (result?.results ?? []).filter((r) => r.temporaryPassword)
  const skippedOrFailed = (result?.results ?? []).filter((r) => r.status !== 'ok')

  const passwordColumns: TableColumn<BatchResultRow>[] = [
    {
      key: 'name',
      header: t('common.name'),
      render: (p) => <span className="font-medium">{p.name ?? '—'}</span>,
    },
    {
      key: 'email',
      header: t('auth.email'),
      render: (p) => p.email ?? '—',
    },
    {
      key: 'temporaryPassword',
      header: t('users.batch.temporaryPassword'),
      render: (p) => <code className="font-mono text-xs">{p.temporaryPassword}</code>,
    },
  ]

  const issueColumns: TableColumn<BatchResultRow>[] = [
    {
      key: 'email',
      header: t('auth.email'),
      render: (r) => <span className="font-medium">{r.email ?? r.id}</span>,
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (r) => t(`users.batch.reasons.${r.reason}`, { defaultValue: r.reason }),
    },
  ]

  // --- B. Render Antarmuka (JSX) ---
  return (
    <Dialog open={!!action} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-h-[90svh] overflow-y-auto sm:max-w-xl"
        data-testid="batch-dialog"
      >
        <DialogHeader>
          <DialogTitle>{action ? t(`users.batch.${action}.title`) : ''}</DialogTitle>
          <DialogDescription>
            {result ? t('users.batch.done') : t('users.batch.confirmIntro', { count })}
          </DialogDescription>
        </DialogHeader>

        {action === 'set_role' && !result && (
          <div className="grid gap-2">
            <Label htmlFor="batch-role">{t('users.batch.newRole')}</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger id="batch-role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {t(roleLabelKey[r])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {!result && preview.isLoading && <Skeleton className="h-16 w-full rounded-xl" />}
        {!result && preview.isError && (
          <p role="alert" className="text-sm text-destructive">
            {getErrorMessage(preview.error, t('common.error'))}
          </p>
        )}

        {shown && (
          <div className="space-y-3 text-sm" data-testid="batch-summary">
            <div className="flex flex-wrap gap-2">
              <Badge>
                {t(result ? 'users.batch.changed' : 'users.batch.willChange', {
                  count: shown.summary.ok,
                })}
              </Badge>
              {shown.summary.skipped > 0 && (
                <Badge variant="secondary">
                  {t('users.batch.skipped', { count: shown.summary.skipped })}
                </Badge>
              )}
              {shown.summary.failed > 0 && (
                <Badge variant="destructive">
                  {t('users.batch.failed', { count: shown.summary.failed })}
                </Badge>
              )}
            </div>
            {reasons.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                {reasons.map(([reason, n]) => (
                  <li key={reason}>
                    {t(`users.batch.reasons.${reason}`, { defaultValue: reason })}: {n}
                  </li>
                ))}
              </ul>
            )}
            {action === 'reset_password' && !result && shown.summary.ok > 0 && (
              <p className="flex items-start gap-2 text-muted-foreground">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                {t('users.batch.resetWarning')}
              </p>
            )}
          </div>
        )}

        {result && passwords.length > 0 && (
          <div className="space-y-3">
            <Alert className="rounded-xl">
              <AlertTitle>{t('users.batch.passwordsTitle')}</AlertTitle>
              <AlertDescription>{t('users.batch.passwordsHelp')}</AlertDescription>
            </Alert>
            <ResponsiveTable<BatchResultRow>
              rows={passwords}
              rowKey={(p) => p.id}
              columns={passwordColumns}
              rowTestId={() => 'temp-password-row'}
            />
            <Button
              variant="outline"
              size="sm"
              className="rounded-full gap-1.5"
              onClick={() =>
                saveCredentialsCsv(
                  passwords.map((p) => ({
                    name: p.name,
                    email: p.email,
                    temporaryPassword: p.temporaryPassword!,
                  })),
                  'temporary-passwords.csv',
                )
              }
            >
              <Download className="size-4" />
              {t('users.batch.downloadPasswords')}
            </Button>
          </div>
        )}

        {result && passwords.length === 0 && skippedOrFailed.length > 0 && (
          <ResponsiveTable<BatchResultRow>
            rows={skippedOrFailed}
            rowKey={(r) => r.id}
            columns={issueColumns}
          />
        )}

        <DialogFooter>
          {result ? (
            <Button className="rounded-full" onClick={close}>
              {t('common.close')}
            </Button>
          ) : (
            <>
              <Button variant="outline" className="rounded-full" onClick={close}>
                {t('common.cancel')}
              </Button>
              <Button
                className="rounded-full"
                variant={
                  action === 'deactivate' || action === 'reset_password' ? 'destructive' : 'default'
                }
                disabled={
                  run.isPending ||
                  preview.isLoading ||
                  preview.isError ||
                  !shown ||
                  shown.summary.ok === 0
                }
                onClick={() => run.mutate()}
              >
                {run.isPending ? t('common.saving') : t('users.batch.confirm')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
