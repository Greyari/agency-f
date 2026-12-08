/**
 * ============================================================================
 * @file ImportDialog.tsx
 * @description Modal impor akun pengguna dari berkas spreadsheet (.csv, .xlsx, .xls)
 *              dalam tiga tahap: pilih file → pratinjau validasi per baris (`dry_run: 1`)
 *              → eksekusi pembuatan akun valid beserta ekspor kata sandi sementara.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Unggah & Pratinjau (`dry_run: 1`): Memvalidasi setiap baris di backend tanpa
 *    menyimpan data dan menampilkan daftar baris gagal (`failedRows`).
 * 2. Eksekusi Impor (`dry_run: 0`): Membuat seluruh akun valid dalam satu
 *    transaksi dan menawarkan unduhan CSV kata sandi sementara.
 * ============================================================================
 */

import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { api } from '@/api/client'
import { downloadFile, saveCredentialsCsv } from '@/lib/download'
import { getErrorMessage, getFieldErrors } from '@/lib/errors'
import type { ImportResult, ImportRow } from '@/types'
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

// ============================================================================
// 1. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Dialog impor massal pengguna dari file CSV/Excel dengan pratinjau validasi.
 */
export default function ImportDialog({
  open,
  onClose,
  onImported,
}: {
  open: boolean
  onClose: () => void
  onImported: () => void
}) {
  // --- A. State & Mutasi Impor ---
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportResult | null>(null)
  const [done, setDone] = useState<ImportResult | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)

  const send = (dryRun: boolean) => {
    const form = new FormData()
    form.append('file', file!)
    form.append('dry_run', dryRun ? '1' : '0')
    return api
      .post<ImportResult>('/users/import', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data)
  }

  const onError = (e: unknown) => {
    setFileError(getFieldErrors(e).file ?? getErrorMessage(e, t('common.error')))
    setPreview(null)
  }

  // [Tahap 1] Jalankan validasi dry-run untuk melihat baris valid & gagal
  const check = useMutation({
    mutationFn: () => send(true),
    onSuccess: (r) => {
      setFileError(null)
      setPreview(r)
    },
    onError,
  })

  // [Tahap 2] Jalankan impor nyata untuk membuat akun valid
  const run = useMutation({
    mutationFn: () => send(false),
    onSuccess: (r) => {
      setDone(r)
      onImported()
      toast.success(t('users.import.imported', { count: r.summary.created }))
    },
    onError,
  })

  const reset = () => {
    setFile(null)
    setPreview(null)
    setDone(null)
    setFileError(null)
    if (input.current) input.current.value = ''
  }

  const close = () => {
    reset()
    onClose()
  }

  const shown = done ?? preview
  const failed = (shown?.rows ?? []).filter((r) => r.status === 'failed')
  const created = (done?.rows ?? []).filter((r) => r.temporaryPassword)

  const failedColumns: TableColumn<ImportRow>[] = [
    {
      key: 'row',
      header: t('users.import.row'),
      className: 'w-16',
      render: (r) => <span className="font-mono text-xs tabular-nums">{r.row}</span>,
    },
    {
      key: 'email',
      header: t('auth.email'),
      render: (r) => <span className="font-medium">{r.email || r.name || '—'}</span>,
    },
    {
      key: 'reason',
      header: t('users.import.reason'),
      render: (r) => (
        <span className="text-destructive">{Object.values(r.errors).flat().join(' ')}</span>
      ),
    },
  ]

  // --- B. Render Antarmuka (JSX) ---
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-h-[90svh] overflow-y-auto sm:max-w-3xl"
        data-testid="import-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t('users.import.title')}</DialogTitle>
          <DialogDescription>{t('users.import.help')}</DialogDescription>
        </DialogHeader>

        {!done && (
          <div className="space-y-3">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full gap-1.5"
              onClick={() =>
                void downloadFile('/users/import/template', 'users-import-template.csv')
              }
            >
              <FileSpreadsheet className="size-4" />
              {t('users.import.template')}
            </Button>
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-border bg-muted/20 p-3">
              <input
                ref={input}
                type="file"
                data-testid="import-file"
                accept=".csv,.txt,.xlsx,.xls"
                className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-full file:border file:bg-background file:px-3 file:py-1.5 file:text-sm"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null)
                  setPreview(null)
                  setFileError(null)
                }}
              />
              <Button
                size="sm"
                className="rounded-full gap-1.5"
                disabled={!file || check.isPending}
                onClick={() => check.mutate()}
              >
                <Upload className="size-4" />
                {check.isPending ? t('users.import.checking') : t('users.import.preview')}
              </Button>
            </div>
            {fileError && (
              <p role="alert" data-testid="import-file-error" className="text-sm text-destructive">
                {fileError}
              </p>
            )}
          </div>
        )}

        {shown && (
          <div className="space-y-3" data-testid="import-summary">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge variant="outline">
                {t('users.import.total', { count: shown.summary.total })}
              </Badge>
              {!done && <Badge>{t('users.import.valid', { count: shown.summary.valid })}</Badge>}
              {done && <Badge>{t('users.import.created', { count: shown.summary.created })}</Badge>}
              {shown.summary.failed > 0 && (
                <Badge variant="destructive">
                  {t('users.import.failed', { count: shown.summary.failed })}
                </Badge>
              )}
            </div>

            {failed.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">{t('users.import.failedRows')}</h3>
                <ResponsiveTable<ImportRow>
                  rows={failed}
                  rowKey={(r) => r.row}
                  columns={failedColumns}
                  rowTestId={() => 'import-failed-row'}
                />
              </div>
            )}

            {done && created.length > 0 && (
              <div className="space-y-2">
                <Alert className="rounded-xl">
                  <AlertTitle>{t('users.batch.passwordsTitle')}</AlertTitle>
                  <AlertDescription>{t('users.batch.passwordsHelp')}</AlertDescription>
                </Alert>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full gap-1.5"
                  onClick={() =>
                    saveCredentialsCsv(
                      created.map((r) => ({
                        name: r.name,
                        email: r.email,
                        temporaryPassword: r.temporaryPassword!,
                      })),
                      'imported-users-passwords.csv',
                    )
                  }
                >
                  <Download className="size-4" />
                  {t('users.batch.downloadPasswords')}
                </Button>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {done ? (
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
                disabled={!preview || preview.summary.valid === 0 || run.isPending}
                onClick={() => run.mutate()}
              >
                {run.isPending
                  ? t('common.saving')
                  : t('users.import.run', { count: preview?.summary.valid ?? 0 })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
