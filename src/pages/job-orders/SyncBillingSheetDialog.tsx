/**
 * ============================================================================
 * @file SyncBillingSheetDialog.tsx
 * @description Modal sinkronisasi 1-klik dari Live Billing Sheet ke draft
 *              Invoice (`POST /job-orders/{id}/sync-billing-sheet`), mendukung
 *              pembuatan draft revisi baru maupun pembaruan draft yang ada.
 *
 * ALUR KERJA (SYNC BILLING SHEET FLOW):
 * 1. Menampilkan daftar draft invoice eksisting (bila ada) dan opsi jenis invoice
 *    (`pre_departure`, `proforma`, `additional`).
 * 2. Opsional memilih proforma pengurang (`lessProformaId`) & `advanceDeduction`
 *    serta tanggal/catatan invoice.
 * 3. Mengirim `POST /job-orders/{id}/sync-billing-sheet` lalu menyegarkan data
 *    billing sheet & membuka detail invoice hasil sinkronisasi bila diinginkan.
 * ============================================================================
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import type { BillingSummary, Invoice, InvoiceType, JobOrder } from '@/types'
import { Button } from '@/components/ui/button'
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
// 1. KOMPONEN UTAMA (SYNC BILLING SHEET DIALOG)
// ============================================================================

/**
 * Dialog 1-klik untuk menyinkronkan semua item `ready` pada Live Billing Sheet
 * menjadi draf invoice/revisi baru atau memperbarui draf yang sudah ada.
 */
export default function SyncBillingSheetDialog({
  open,
  onOpenChange,
  jobOrder,
  invoices,
  onSynced,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  jobOrder: Pick<JobOrder, 'id' | 'jo_number' | 'currency'>
  invoices: BillingSummary['invoices']
  onSynced: () => void
}) {
  // --- A. State & Opsi Invoice ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const navigate = useNavigate()

  const draftInvoices = invoices.filter((inv) => inv.status === 'draft')
  const proformaInvoices = invoices.filter(
    (inv) => inv.type === 'proforma' && inv.status !== 'void',
  )

  const [targetDraftId, setTargetDraftId] = useState<string>(
    () => draftInvoices[0]?.id ?? '__new__',
  )
  const [type, setType] = useState<InvoiceType>('pre_departure')
  const [invoiceDate, setInvoiceDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [lessProformaId, setLessProformaId] = useState<string>('__none__')
  const [advanceDeduction, setAdvanceDeduction] = useState('')
  const [notes, setNotes] = useState('')

  // --- B. Mutasi Sync & Save Revision ---
  // [Tahap 1] Kirim POST /job-orders/{id}/sync-billing-sheet
  const sync = useMutation({
    mutationFn: async () => {
      const res = await api.post<{ data: Invoice }>(
        `/job-orders/${jobOrder.id}/sync-billing-sheet`,
        {
          ...(targetDraftId !== '__new__' ? { invoiceId: targetDraftId } : {}),
          type,
          invoiceDate: invoiceDate || null,
          notes: notes.trim() || null,
          ...(type !== 'proforma' && lessProformaId !== '__none__'
            ? { lessProformaId }
            : {}),
          ...(type !== 'proforma' && advanceDeduction.trim()
            ? { advanceDeduction: advanceDeduction.trim() }
            : {}),
        },
      )
      return res.data.data
    },
    onSuccess: (saved) => {
      toast.success(
        isId
          ? 'Live Billing Sheet berhasil disinkronkan ke invoice.'
          : 'Live Billing Sheet synced to invoice draft.',
      )
      onOpenChange(false)
      onSynced()
      navigate(`/invoices/${saved.id}`)
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  // --- C. Render Dialog Sinkronisasi ---
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto rounded-2xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RefreshCw className="size-4" />
            {t('board.syncSaveRevision')}
          </DialogTitle>
          <DialogDescription>
            {isId
              ? `Menyinkronkan seluruh baris Ready dari ${jobOrder.jo_number} sesuai urutan saat ini ke draf invoice.`
              : `Syncs all Ready items on ${jobOrder.jo_number} in current row order into a draft invoice.`}
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            sync.mutate()
          }}
        >
          {draftInvoices.length > 0 && (
            <div className="grid gap-2">
              <Label>{isId ? 'Target Draf Invoice' : 'Target Draft Invoice'}</Label>
              <Select value={targetDraftId} onValueChange={setTargetDraftId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__new__">
                    {isId ? '+ Buat draf invoice baru' : '+ Create new draft invoice'}
                  </SelectItem>
                  {draftInvoices.map((inv) => (
                    <SelectItem key={inv.id} value={inv.id}>
                      {inv.display_number || t('invoices.draftNoNumber')} · {t(`invoices.${inv.type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>{t('invoices.type')}</Label>
              <Select value={type} onValueChange={(v) => setType(v as InvoiceType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pre_departure">{t('invoices.pre_departure')}</SelectItem>
                  <SelectItem value="proforma">{t('invoices.proforma')}</SelectItem>
                  <SelectItem value="additional">{t('invoices.additional')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="sync-inv-date">{t('invoices.invoiceDate')}</Label>
              <Input
                id="sync-inv-date"
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
              />
            </div>
          </div>

          {type !== 'proforma' && proformaInvoices.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>{t('invoices.lessProforma')}</Label>
                <Select value={lessProformaId} onValueChange={setLessProformaId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t('invoices.noProforma')}</SelectItem>
                    {proformaInvoices.map((pf) => (
                      <SelectItem key={pf.id} value={pf.id}>
                        {pf.display_number || t('invoices.proforma')} ({pf.total})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="sync-adv">{t('invoices.advanceDeduction')}</Label>
                <Input
                  id="sync-adv"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={advanceDeduction}
                  onChange={(e) => setAdvanceDeduction(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="sync-notes">{t('common.notes')}</Label>
            <Textarea
              id="sync-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              className="rounded-full bg-primary font-semibold text-primary-foreground hover:bg-gold-600"
              disabled={sync.isPending}
            >
              {sync.isPending ? t('common.saving') : t('board.syncSaveRevision')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
