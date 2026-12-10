/**
 * ============================================================================
 * @file JobSheetAttachmentsDialog.tsx
 * @description Modal pengelola lampiran bukti/kuotasi vendor pada satu item
 *              Job Sheet, dengan pembatasan unduh berbasis `can_download`,
 *              unggah berkas multiparts, dan konfirmasi hapus permanen.
 *
 * ALUR KERJA (ATTACHMENTS DIALOG FLOW):
 * 1. Menampilkan daftar lampiran item aktif (atau `<EmptyState>` jika kosong).
 * 2. Untuk setiap berkas dengan `can_download !== false`, meminta signed URL
 *    sementara via `GET /job-order-item-attachments/{id}/download` dan membuka
 *    di tab baru (dengan penanganan 403 via toast).
 * 3. Jika `canAttach` aktif, menyediakan unggah berkas via `POST .../attachments`
 *    dan penghapusan berkas setelah konfirmasi `<AlertDialog>`.
 * ============================================================================
 */

import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import { toast } from 'sonner'
import { Download, Eye, Paperclip, Trash2, Upload } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatDate, formatFileSize } from '@/lib/format'
import type { JobOrderItem, JobOrderItemAttachment } from '@/types'
import AttachmentPreviewDialog from '@/components/AttachmentPreviewDialog'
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
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'

// ============================================================================
// 1. KOMPONEN UTAMA (JOB SHEET ATTACHMENTS DIALOG)
// ============================================================================

/**
 * The receipts and vendor quotes behind one item's cost. Everyone who can open
 * the job sheet sees the file names; uploading and deleting need `canAttach`.
 */
export default function JobSheetAttachmentsDialog({
  item,
  canAttach,
  onClose,
  onChanged,
}: {
  item: JobOrderItem | null
  canAttach: boolean
  onClose: () => void
  /** After an upload or a delete: refresh the sheet behind (the file count is a column). */
  onChanged: () => void
}) {
  // --- A. State & Referensi Input ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const fileInput = useRef<HTMLInputElement>(null)
  const [deleteTarget, setDeleteTarget] = useState<JobOrderItemAttachment | null>(null)
  const [previewTarget, setPreviewTarget] = useState<JobOrderItemAttachment | null>(null)
  const [opening, setOpening] = useState<string | null>(null)

  // --- B. Mutasi Upload, Hapus & Unduh Signed Link ---
  // [Tahap 1] Unggah berkas lampiran baru
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData()
      formData.append('file', file)
      return api.post(`/job-order-items/${item!.id}/attachments`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      onChanged()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
    onSettled: () => {
      if (fileInput.current) fileInput.current.value = ''
    },
  })

  // [Tahap 2] Hapus berkas lampiran permanen
  const remove = useMutation({
    mutationFn: (attachment: JobOrderItemAttachment) =>
      api.delete(`/job-order-item-attachments/${attachment.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      onChanged()
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, t('common.error')))
      setDeleteTarget(null)
    },
  })

  // [Tahap 3] Buka lampiran melalui signed URL sementara (valid 5 menit)
  const open = async (attachment: JobOrderItemAttachment) => {
    setOpening(attachment.id)
    try {
      const { data } = await api.get<{ url: string }>(
        `/job-order-item-attachments/${attachment.id}/download`,
      )
      window.open(data.url, '_blank')
    } catch (e) {
      toast.error(
        axios.isAxiosError(e) && e.response?.status === 403
          ? t('jobSheet.attachments.forbidden')
          : t('jobSheet.attachments.downloadFailed'),
      )
    } finally {
      setOpening(null)
    }
  }

  const files = item?.attachments ?? []

  // --- C. Render Dialog Lampiran & Konfirmasi Hapus ---
  return (
    <>
      <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92svh] overflow-y-auto rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('jobSheet.attachments.title')}</DialogTitle>
            <DialogDescription>{item?.description ?? ''}</DialogDescription>
          </DialogHeader>

          {files.length === 0 ? (
            <EmptyState
              icon={<Paperclip />}
              title={t('common.noData')}
              description={t('jobSheet.attachments.none')}
            />
          ) : (
            <ul
              className="divide-y divide-border rounded-xl border border-border bg-muted/20"
              aria-label={t('jobSheet.attachments.title')}
            >
              {files.map((file) => (
                <li
                  key={file.id}
                  className="flex items-center gap-3 px-3.5 py-2.5 text-sm"
                >
                  <Paperclip
                    className="size-4 shrink-0 text-gold-text"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" title={file.file_name}>
                      {file.file_name}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {formatFileSize(file.size)} · {formatDate(file.created_at)}
                    </div>
                    {file.can_download === false && (
                      <div
                        className="text-xs text-muted-foreground"
                        data-testid="no-download"
                      >
                        {t('jobSheet.attachments.forbidden')}
                      </div>
                    )}
                  </div>
                  {/* The list says in advance whether the API would open it for this caller: no button to click and be refused. */}
                  {file.can_download !== false && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 rounded-full"
                        title={isId ? 'Pratinjau' : 'Preview'}
                        aria-label={`${isId ? 'Pratinjau' : 'Preview'} ${file.file_name}`}
                        onClick={() => setPreviewTarget(file)}
                      >
                        <Eye className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 rounded-full"
                        aria-label={t('jobSheet.attachments.open', {
                          name: file.file_name,
                        })}
                        disabled={opening === file.id}
                        onClick={() => void open(file)}
                      >
                        <Download className="size-4" />
                      </Button>
                    </>
                  )}
                  {canAttach && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 rounded-full text-destructive hover:text-destructive"
                      aria-label={t('jobSheet.attachments.delete', {
                        name: file.file_name,
                      })}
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
            <div className="grid gap-1.5">
              <input
                ref={fileInput}
                type="file"
                className="sr-only"
                aria-label={t('jobSheet.attachments.file')}
                accept=".pdf,.jpg,.jpeg,.png,.zip,.xls,.xlsx"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) upload.mutate(file)
                }}
              />
              <Button
                type="button"
                variant="outline"
                className="justify-self-start rounded-full"
                disabled={upload.isPending}
                onClick={() => fileInput.current?.click()}
              >
                <Upload className="mr-1.5 size-4" />{' '}
                {upload.isPending
                  ? t('jobSheet.attachments.uploading')
                  : t('jobSheet.attachments.upload')}
              </Button>
              <p className="text-xs text-muted-foreground">
                {t('jobSheet.attachments.limits')}
              </p>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={onClose}
            >
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

      <AlertDialogContent className="rounded-2xl">
          <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

      <AlertDialogHeader>
            <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

      <AlertDialogTitle>
              {t('jobSheet.attachments.confirmDeleteTitle')}
            </AlertDialogTitle>
            <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

      <AlertDialogDescription>
              <span className="font-medium">{deleteTarget?.file_name}</span> —{' '}
              {t('jobSheet.attachments.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

      <AlertDialogFooter>
            <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

      <AlertDialogCancel className="rounded-full">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AttachmentPreviewDialog
        attachment={previewTarget}
        itemDescription={item?.description}
        onClose={() => setPreviewTarget(null)}
      />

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
    </>
  )
}
