import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatDate, formatFileSize } from '@/lib/format'
import type { JobOrderItem, JobOrderItemAttachment } from '@/types'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Download, Paperclip, Trash2, Upload } from 'lucide-react'

/**
 * The receipts and vendor quotes behind one item's cost. Everyone who can open the job sheet sees the file names;
 * uploading and deleting need `canAttach`. A receipt shows the cost, so the API opens it only for a role that sees
 * costs or for whoever uploaded it. Each file says so in advance (`can_download`) and the button is left out when it
 * would be refused; a 403 that still gets through (a regrant in between) is explained in a toast.
 */
export default function JobSheetAttachmentsDialog({ item, canAttach, onClose, onChanged }: {
  item: JobOrderItem | null
  canAttach: boolean
  onClose: () => void
  /** After an upload or a delete: refresh the sheet behind (the file count is a column). */
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const fileInput = useRef<HTMLInputElement>(null)
  const [deleteTarget, setDeleteTarget] = useState<JobOrderItemAttachment | null>(null)
  const [opening, setOpening] = useState<string | null>(null)

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData()
      formData.append('file', file)
      return api.post(`/job-order-items/${item!.id}/attachments`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })
    },
    onSuccess: () => { toast.success(t('common.saved')); onChanged() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
    onSettled: () => { if (fileInput.current) fileInput.current.value = '' },
  })

  const remove = useMutation({
    mutationFn: (attachment: JobOrderItemAttachment) => api.delete(`/job-order-item-attachments/${attachment.id}`),
    onSuccess: () => { toast.success(t('common.deleted')); setDeleteTarget(null); onChanged() },
    onError: (e) => { toast.error(getErrorMessage(e, t('common.error'))); setDeleteTarget(null) },
  })

  // The API answers with a relative signed link (valid 5 minutes) that the API itself streams, like the invoice attachments.
  const open = async (attachment: JobOrderItemAttachment) => {
    setOpening(attachment.id)
    try {
      const { data } = await api.get<{ url: string }>(`/job-order-item-attachments/${attachment.id}/download`)
      window.open(data.url, '_blank')
    } catch (e) {
      toast.error(axios.isAxiosError(e) && e.response?.status === 403 ? t('jobSheet.attachments.forbidden') : t('jobSheet.attachments.downloadFailed'))
    } finally {
      setOpening(null)
    }
  }

  const files = item?.attachments ?? []

  return (
    <>
      <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('jobSheet.attachments.title')}</DialogTitle>
            <DialogDescription>{item?.description ?? ''}</DialogDescription>
          </DialogHeader>

          {files.length === 0 ? (
            <EmptyState icon={<Paperclip />} title={t('common.noData')} description={t('jobSheet.attachments.none')} />
          ) : (
            <ul className="divide-y rounded-md border" aria-label={t('jobSheet.attachments.title')}>
              {files.map((file) => (
                <li key={file.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" title={file.file_name}>{file.file_name}</div>
                    <div className="text-xs text-muted-foreground">{formatFileSize(file.size)} · {formatDate(file.created_at)}</div>
                    {file.can_download === false && <div className="text-xs text-muted-foreground" data-testid="no-download">{t('jobSheet.attachments.forbidden')}</div>}
                  </div>
                  {/* The list says in advance whether the API would open it for this caller: no button to click and be refused. */}
                  {file.can_download !== false && (
                    <Button
                      variant="ghost" size="icon" className="size-8"
                      aria-label={t('jobSheet.attachments.open', { name: file.file_name })}
                      disabled={opening === file.id}
                      onClick={() => void open(file)}
                    >
                      <Download className="size-4" />
                    </Button>
                  )}
                  {canAttach && (
                    <Button
                      variant="ghost" size="icon" className="size-8 text-destructive hover:text-destructive"
                      aria-label={t('jobSheet.attachments.delete', { name: file.file_name })}
                      onClick={() => setDeleteTarget(file)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canAttach && (
            <div className="grid gap-1">
              <input
                ref={fileInput}
                type="file"
                className="sr-only"
                aria-label={t('jobSheet.attachments.file')}
                accept=".pdf,.jpg,.jpeg,.png,.zip,.xls,.xlsx"
                onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate(file) }}
              />
              <Button type="button" variant="outline" className="justify-self-start" disabled={upload.isPending} onClick={() => fileInput.current?.click()}>
                <Upload className="mr-1 size-4" /> {upload.isPending ? t('jobSheet.attachments.uploading') : t('jobSheet.attachments.upload')}
              </Button>
              <p className="text-xs text-muted-foreground">{t('jobSheet.attachments.limits')}</p>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('jobSheet.attachments.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleteTarget?.file_name}</span> — {t('jobSheet.attachments.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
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
