import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { downloadFile } from '@/lib/download'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatCurrencyAmount, formatDate } from '@/lib/format'
import { invalidateInvoices, invoiceFileName } from '@/lib/invoices'
import { useDirty } from '@/hooks/use-dirty'
import { useCan } from '@/store/auth'
import type { BankAccount, Invoice } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field-error'
import { Download, TriangleAlert } from 'lucide-react'

interface ActionProps { invoice: Invoice; open: boolean; onOpenChange: (open: boolean) => void }

/** The PDF is the document now: it is fetched with the bearer token (a plain link cannot carry it) and saved. */
export function DownloadPdfButton({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)

  const download = async () => {
    setBusy(true)
    try {
      await downloadFile(`/invoices/${invoice.id}/pdf`, invoiceFileName(invoice))
    } catch {
      // The answer is a blob, so there is no JSON message to show.
      toast.error(t('invoices.downloadFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button type="button" variant="outline" disabled={busy} onClick={() => void download()}>
      <Download className="mr-1 size-4" /> {busy ? t('invoices.downloading') : t('invoices.downloadPdf')}
    </Button>
  )
}

/** Issue: a number is assigned and the invoice locks. The API decides every refusal; its message is shown as a toast. */
export function IssueDialog({ invoice, open, onOpenChange }: ActionProps) {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const { data: accounts, isLoading } = useQuery({
    queryKey: ['bank-accounts', { currency: invoice.currency, activeOnly: true }],
    enabled: open,
    queryFn: async () => (await api.get<{ data: BankAccount[] }>('/bank-accounts', { params: { currency: invoice.currency, activeOnly: 1 } })).data.data,
  })
  const bank = accounts?.find((a) => a.is_default)

  const issue = useMutation({
    mutationFn: () => api.post(`/invoices/${invoice.id}/issue`),
    onSuccess: () => {
      toast.success(t('invoices.issue.done'))
      invalidateInvoices(qc, { invoiceId: invoice.id, jobOrderId: invoice.job_order_id })
      onOpenChange(false)
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  return (
    <AlertDialog open={open} onOpenChange={(o) => !issue.isPending && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('invoices.issue.title')}</AlertDialogTitle>
          <AlertDialogDescription>{t('invoices.issue.body')}</AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border p-3 text-sm" data-testid="issue-summary">
          <dt className="text-muted-foreground">{t('invoices.total')}</dt>
          <dd className="font-medium tabular-nums">{formatCurrencyAmount(invoice.currency, invoice.total)}</dd>
          <dt className="text-muted-foreground">{t('invoices.invoiceDate')}</dt>
          <dd>{invoice.invoice_date ? formatDate(invoice.invoice_date) : t('invoices.issue.today')}</dd>
          <dt className="text-muted-foreground">{t('invoices.issue.account')}</dt>
          <dd className="min-w-0 break-words">
            {isLoading ? t('common.loading') : bank ? `${bank.bank_name} · ${bank.account_number}` : '—'}
          </dd>
        </dl>
        {!isLoading && !bank && (
          <Alert variant="destructive" data-testid="issue-no-bank">
            <TriangleAlert aria-hidden />
            <AlertDescription>{t('invoices.issue.noBank', { currency: invoice.currency })}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={issue.isPending}>{t('common.cancel')}</AlertDialogCancel>
          {/* A plain button, not AlertDialogAction: that one closes the dialog before the API has answered. */}
          <Button disabled={issue.isPending} onClick={() => issue.mutate()}>
            {issue.isPending ? t('invoices.issue.issuing') : t('invoices.issue.confirm')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function MarkPaidDialog({ invoice, open, onOpenChange }: ActionProps) {
  if (!open) return null
  return <MarkPaidForm invoice={invoice} onOpenChange={onOpenChange} />
}

function MarkPaidForm({ invoice, onOpenChange }: Omit<ActionProps, 'open'>) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  // Local calendar day: a payment cannot be dated in the future.
  const today = format(new Date(), 'yyyy-MM-dd')
  const [paidAt, setPaidAt] = useState(today)
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(true, { paidAt })

  const pay = useMutation({
    mutationFn: () => api.post(`/invoices/${invoice.id}/mark-paid`, { paidAt: paidAt || null }),
    onSuccess: () => {
      toast.success(t('invoices.markPaidDone'))
      invalidateInvoices(qc, { invoiceId: invoice.id, jobOrderId: invoice.job_order_id })
      onOpenChange(false)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  return (
    <Dialog open onOpenChange={onOpenChange} dirty={dirty}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('invoices.markPaid')}</DialogTitle>
          <DialogDescription>{t('invoices.markPaidBody')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setErrors({}); pay.mutate() }}>
          <div className="grid gap-2">
            <Label htmlFor="paid-at">{t('invoices.paidOn')}</Label>
            <Input id="paid-at" type="date" required max={today} min="1900-01-01" aria-invalid={!!errors.paidAt} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
            <FieldError message={errors.paidAt} />
          </div>
          <p className="text-sm text-muted-foreground">{t('invoices.markPaidIrreversible')}</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={pay.isPending || !paidAt}>{pay.isPending ? t('common.saving') : t('invoices.markPaid')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ReviseDialog({ invoice, open, onOpenChange }: ActionProps) {
  if (!open) return null
  return <ReviseForm invoice={invoice} onOpenChange={onOpenChange} />
}

function ReviseForm({ invoice, onOpenChange }: Omit<ActionProps, 'open'>) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const canDiscard = useCan('invoices.delete')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(true, { reason })

  const revise = useMutation({
    mutationFn: async () => (await api.post<{ data: Invoice }>(`/invoices/${invoice.id}/revise`, { reason: reason.trim() })).data.data,
    onSuccess: (draft) => {
      toast.success(t('invoices.revise.done'))
      invalidateInvoices(qc, { invoiceId: invoice.id, jobOrderId: invoice.job_order_id })
      onOpenChange(false)
      navigate(`/invoices/${draft.id}`)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  return (
    <Dialog open onOpenChange={onOpenChange} dirty={dirty}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('invoices.revise.title')}</DialogTitle>
          <DialogDescription>{t('invoices.revise.body', { next: invoice.revision + 1 })}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setErrors({}); revise.mutate() }}>
          <div className="grid gap-2">
            <Label htmlFor="revise-reason">{t('invoices.revise.reason')} *</Label>
            <Textarea id="revise-reason" rows={3} maxLength={500} required aria-invalid={!!errors.reason} value={reason} onChange={(e) => setReason(e.target.value)} />
            <FieldError message={errors.reason} />
            <FieldError message={errors.status} />
          </div>
          {!canDiscard && <p className="text-sm text-muted-foreground" data-testid="revise-discard-note">{t('invoices.revise.adminOnlyDiscard')}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={revise.isPending || !reason.trim()}>{revise.isPending ? t('common.saving') : t('invoices.revise.confirm')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Delete a draft for good. A revision draft also gives the version it replaced back (the API answers 422 when it cannot). */
export function DeleteInvoiceDialog({ invoice, open, onOpenChange }: ActionProps) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const parentId = invoice.revises_invoice_id

  const remove = useMutation({
    mutationFn: () => api.delete(`/invoices/${invoice.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      // Not the deleted invoice's own key: the page is still mounted for a moment and would ask for a 404.
      invalidateInvoices(qc, { invoiceId: parentId ?? undefined, jobOrderId: invoice.job_order_id })
      onOpenChange(false)
      navigate(parentId ? `/invoices/${parentId}` : '/invoices')
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  return (
    <AlertDialog open={open} onOpenChange={(o) => !remove.isPending && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('invoices.delete.title')}</AlertDialogTitle>
          <AlertDialogDescription>{parentId ? t('invoices.delete.bodyRevision') : t('invoices.delete.body')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t('common.cancel')}</AlertDialogCancel>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {t('common.delete')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
