import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { api } from '@/api/client'
import { downloadFile, saveCredentialsCsv } from '@/lib/download'
import { getErrorMessage, getFieldErrors } from '@/lib/errors'
import type { ImportResult } from '@/types'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

/**
 * Import accounts from a sheet in three steps: pick a file → PREVIEW (every row validated exactly as the import will,
 * nothing written) → import the valid rows. Rows that fail are listed with the reason and skipped; the rest are created
 * in one transaction with temporary passwords, shown once.
 */
export default function ImportDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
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
    return api.post<ImportResult>('/users/import', form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  }

  const onError = (e: unknown) => {
    setFileError(getFieldErrors(e).file ?? getErrorMessage(e, t('common.error')))
    setPreview(null)
  }

  const check = useMutation({ mutationFn: () => send(true), onSuccess: (r) => { setFileError(null); setPreview(r) }, onError })
  const run = useMutation({
    mutationFn: () => send(false),
    onSuccess: (r) => { setDone(r); onImported(); toast.success(t('users.import.imported', { count: r.summary.created })) },
    onError,
  })

  const reset = () => { setFile(null); setPreview(null); setDone(null); setFileError(null); if (input.current) input.current.value = '' }
  const close = () => { reset(); onClose() }

  const shown = done ?? preview
  const failed = (shown?.rows ?? []).filter((r) => r.status === 'failed')
  const created = (done?.rows ?? []).filter((r) => r.temporaryPassword)

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl" data-testid="import-dialog">
        <DialogHeader>
          <DialogTitle>{t('users.import.title')}</DialogTitle>
          <DialogDescription>{t('users.import.help')}</DialogDescription>
        </DialogHeader>

        {!done && (
          <div className="space-y-3">
            <Button variant="outline" size="sm" onClick={() => void downloadFile('/users/import/template', 'users-import-template.csv')}>
              <FileSpreadsheet className="mr-1 size-4" /> {t('users.import.template')}
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={input}
                type="file"
                data-testid="import-file"
                accept=".csv,.txt,.xlsx,.xls"
                className="text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setFileError(null) }}
              />
              <Button size="sm" disabled={!file || check.isPending} onClick={() => check.mutate()}>
                <Upload className="mr-1 size-4" /> {check.isPending ? t('users.import.checking') : t('users.import.preview')}
              </Button>
            </div>
            {fileError && <p role="alert" data-testid="import-file-error" className="text-sm text-destructive">{fileError}</p>}
          </div>
        )}

        {shown && (
          <div className="space-y-3" data-testid="import-summary">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge variant="outline">{t('users.import.total', { count: shown.summary.total })}</Badge>
              {!done && <Badge>{t('users.import.valid', { count: shown.summary.valid })}</Badge>}
              {done && <Badge>{t('users.import.created', { count: shown.summary.created })}</Badge>}
              {shown.summary.failed > 0 && <Badge variant="destructive">{t('users.import.failed', { count: shown.summary.failed })}</Badge>}
            </div>

            {failed.length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-medium">{t('users.import.failedRows')}</h3>
                <Table>
                  <TableHeader><TableRow><TableHead className="w-16">{t('users.import.row')}</TableHead><TableHead>{t('auth.email')}</TableHead><TableHead>{t('users.import.reason')}</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {failed.map((r) => (
                      <TableRow key={r.row} data-testid="import-failed-row">
                        <TableCell>{r.row}</TableCell>
                        <TableCell>{r.email || r.name || '—'}</TableCell>
                        <TableCell className="text-destructive">{Object.values(r.errors).flat().join(' ')}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {done && created.length > 0 && (
              <div className="space-y-2">
                <Alert>
                  <AlertTitle>{t('users.batch.passwordsTitle')}</AlertTitle>
                  <AlertDescription>{t('users.batch.passwordsHelp')}</AlertDescription>
                </Alert>
                <Button variant="outline" size="sm" onClick={() => saveCredentialsCsv(created.map((r) => ({ name: r.name, email: r.email, temporaryPassword: r.temporaryPassword! })), 'imported-users-passwords.csv')}>
                  <Download className="mr-1 size-4" /> {t('users.batch.downloadPasswords')}
                </Button>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {done ? (
            <Button onClick={close}>{t('common.close')}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={close}>{t('common.cancel')}</Button>
              <Button disabled={!preview || preview.summary.valid === 0 || run.isPending} onClick={() => run.mutate()}>
                {run.isPending ? t('common.saving') : t('users.import.run', { count: preview?.summary.valid ?? 0 })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
