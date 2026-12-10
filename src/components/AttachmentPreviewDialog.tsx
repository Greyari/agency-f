/**
 * ============================================================================
 * @file AttachmentPreviewDialog.tsx
 * @description Modal pratinjau profesional untuk lampiran bukti/kuotasi vendor
 *              (`job_order_item_attachments`) dengan dukungan gambar & PDF inline,
 *              tautan buka di tab baru, dan informasi ukuran/tanggal berkas.
 *
 * ALUR KERJA (ATTACHMENT PREVIEW FLOW):
 * 1. Ketika prop `attachment` bernilai non-null dan `can_download !== false`,
 *    mengambil signed URL sementara via `useQuery` ke
 *    `GET /job-order-item-attachments/{id}/download`.
 * 2. Mendeteksi ekstensi berkas (`png/jpg/jpeg/webp/gif` -> `<img>`, `pdf` ->
 *    `<iframe>`, lainnya -> kartu informasi + tombol unduh langsung).
 * 3. Menangani pembatasan akses 403 atau galat jaringan dengan pesan aman dan
 *    tombol Muat Ulang.
 * ============================================================================
 */

import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import {
  AlertCircle,
  Download,
  ExternalLink,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  RefreshCw,
} from 'lucide-react'
import { api } from '@/api/client'
import { formatDate, formatFileSize } from '@/lib/format'
import type { JobOrderItemAttachment } from '@/types'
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
// 1. DEFINISI TIPE DATA & HELPER EKSTENSI (TYPES & FILE KIND HELPERS)
// ============================================================================

export interface AttachmentPreviewDialogProps {
  /** Lampiran yang sedang dipratinjau (`null` = modal tertutup). */
  attachment: JobOrderItemAttachment | null
  /** Deskripsi singkat baris item Job Sheet induk (opsional). */
  itemDescription?: string
  /** Callback saat modal ditutup. */
  onClose: () => void
}

type PreviewKind = 'image' | 'pdf' | 'other'

/** Menentukan tipe pratinjau visual berdasarkan ekstensi nama berkas. */
function detectPreviewKind(fileName: string): PreviewKind {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) return 'image'
  if (ext === 'pdf') return 'pdf'
  return 'other'
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Dialog pratinjau berkas lampiran Job Sheet dengan fallback unduh aman.
 */
export default function AttachmentPreviewDialog({
  attachment,
  itemDescription,
  onClose,
}: AttachmentPreviewDialogProps) {
  // --- A. Lokalisasi & Pengambilan Signed URL ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id') ?? false
  const canDownload = attachment ? attachment.can_download !== false : false

  const {
    data: signedUrl,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['attachment-preview', attachment?.id],
    queryFn: async () => {
      const { data } = await api.get<{ url: string }>(
        `/job-order-item-attachments/${attachment!.id}/download`,
      )
      return data.url
    },
    enabled: Boolean(attachment && canDownload),
    staleTime: 60_000,
    retry: false,
  })

  const forbidden = Boolean(attachment && !canDownload)
  const errorMsg = forbidden
    ? t('jobSheet.attachments.forbidden')
    : isError
      ? axios.isAxiosError(error) && error.response?.status === 403
        ? t('jobSheet.attachments.forbidden')
        : t('jobSheet.attachments.downloadFailed')
      : null

  // --- B. Render Dialog Pratinjau ---
  const kind = attachment ? detectPreviewKind(attachment.file_name) : 'other'
  const KindIcon = kind === 'image' ? FileImage : kind === 'pdf' ? FileText : FileSpreadsheet

  return (
    <Dialog open={!!attachment} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[92svh] flex-col overflow-hidden rounded-2xl sm:max-w-3xl">
        <DialogHeader className="border-b border-border pb-3 pr-6">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
              <KindIcon className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-base font-bold">
                {attachment?.file_name ?? ''}
              </DialogTitle>
              <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                {itemDescription && <span className="truncate">{itemDescription}</span>}
                {attachment && (
                  <Badge variant="outline" className="rounded-full font-mono text-[10px]">
                    {formatFileSize(attachment.size)} · {formatDate(attachment.created_at)}
                  </Badge>
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Area Konten Pratinjau */}
        <div className="flex-1 overflow-auto py-2">
          {isLoading && (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-muted/20 text-xs text-muted-foreground">
              <Loader2 className="size-6 animate-spin text-foreground" />
              <span>{isId ? 'Memuat pratinjau lampiran...' : 'Loading attachment preview...'}</span>
            </div>
          )}

          {!isLoading && errorMsg && (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center text-sm text-destructive">
              <AlertCircle className="size-7" />
              <p>{errorMsg}</p>
              {attachment && canDownload && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => void refetch()}
                >
                  <RefreshCw className="mr-1.5 size-3.5" />
                  {t('common.retry')}
                </Button>
              )}
            </div>
          )}

          {!isLoading && !errorMsg && signedUrl && kind === 'image' && (
            <div className="flex items-center justify-center rounded-xl border border-border bg-muted/20 p-3">
              <img
                src={signedUrl}
                alt={attachment?.file_name ?? 'Attachment'}
                className="max-h-[65vh] w-auto rounded-lg object-contain shadow-xs"
              />
            </div>
          )}

          {!isLoading && !errorMsg && signedUrl && kind === 'pdf' && (
            <iframe
              src={signedUrl}
              title={attachment?.file_name ?? 'PDF Preview'}
              className="h-[65vh] w-full rounded-xl border border-border bg-white"
            />
          )}

          {!isLoading && !errorMsg && signedUrl && kind === 'other' && (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
              <Paperclip className="size-8 text-muted-foreground" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {attachment?.file_name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {isId
                    ? 'Pratinjau langsung tidak tersedia untuk format berkas ini. Silakan unduh atau buka di tab baru.'
                    : 'Inline preview is not available for this file type. Open in a new tab or download it directly.'}
                </p>
              </div>
              <Button asChild size="sm" className="rounded-full">
                <a href={signedUrl} target="_blank" rel="noreferrer">
                  <Download className="mr-1.5 size-3.5" />
                  {isId ? 'Unduh Berkas' : 'Download File'}
                </a>
              </Button>
            </div>
          )}
        </div>

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 sm:justify-between">
          <div>
            {signedUrl && (
              <Button asChild type="button" variant="outline" size="sm" className="rounded-full">
                <a href={signedUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="mr-1.5 size-3.5" />
                  {isId ? 'Buka di Tab Baru' : 'Open in New Tab'}
                </a>
              </Button>
            )}
          </div>
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onClose}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
