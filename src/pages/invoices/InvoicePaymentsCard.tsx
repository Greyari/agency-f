/**
 * ============================================================================
 * @file InvoicePaymentsCard.tsx
 * @description Kartu Buku Besar Cicilan & Pembayaran (`Installment Payments Ledger`)
 *              pada halaman detail invoice: menampilkan Total, Sudah Dibayar,
 *              Sisa Tagihan, panduan DP 50% / 50%, tabel riwayat cicilan,
 *              modal `+ Catat Pembayaran`, serta dialog konfirmasi hapus pembayaran.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Kalkulasi Saldo: Membaca `total`, `paid_amount`, `balance_due`, dan daftar
 *    `payments` dari objek `invoice` (serta menampilkan panduan DP 50%/50%).
 * 2. Modal Catat Pembayaran: Memuat rekening bank aktif per mata uang invoice,
 *    menyediakan pintasan isi cepat `50% DP` & `Sisa Penuh`, lalu mengirim
 *    `POST /invoices/{id}/payments`.
 * 3. Hapus Pembayaran: Mengirim `DELETE /invoice-payments/{paymentId}` setelah
 *    konfirmasi dan menyegarkan cache invoice/job-order/vessel.
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Banknote, Info, Plus, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { formatCurrencyAmount, formatDate, todayInJakarta } from '@/lib/format'
import { invalidateInvoices } from '@/lib/invoices'
import { useDirty } from '@/hooks/use-dirty'
import type { BankAccount, Invoice, InvoicePayment } from '@/types'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA & FORM MODAL (TYPES & RECORD PAYMENT MODAL)
// ============================================================================

interface PaymentFormState {
  paymentDate: string
  amount: string
  bankAccountId: string
  reference: string
  notes: string
}

/**
 * Dialog pencatatan cicilan/pelunasan bertahap untuk invoice terbit.
 */
function RecordPaymentDialog({
  invoice,
  balanceDue,
  open,
  onOpenChange,
}: {
  invoice: Invoice
  balanceDue: number
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  if (!open) return null
  return (
    <RecordPaymentForm
      invoice={invoice}
      balanceDue={balanceDue}
      onOpenChange={onOpenChange}
    />
  )
}

function RecordPaymentForm({
  invoice,
  balanceDue,
  onOpenChange,
}: {
  invoice: Invoice
  balanceDue: number
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const today = todayInJakarta()
  const totalNum = Number(invoice.total || 0)

  const { data: accounts = [] } = useQuery({
    queryKey: ['bank-accounts', { currency: invoice.currency, activeOnly: true }],
    queryFn: async () =>
      (
        await api.get<{ data: BankAccount[] }>('/bank-accounts', {
          params: { currency: invoice.currency, activeOnly: 1 },
        })
      ).data.data,
  })

  const defaultBank = accounts.find((a) => a.is_default)?.id ?? ''

  const [form, setForm] = useState<PaymentFormState>({
    paymentDate: today,
    amount: balanceDue > 0 ? balanceDue.toFixed(2) : '',
    bankAccountId: '',
    reference: '',
    notes: '',
  })
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(true, form)

  const activeBankId = form.bankAccountId === '__none__' ? '' : form.bankAccountId || defaultBank

  const save = useMutation({
    mutationFn: () =>
      api.post(`/invoices/${invoice.id}/payments`, {
        paymentDate: form.paymentDate,
        amount: form.amount,
        bankAccountId: activeBankId || null,
        reference: form.reference.trim() === '' ? null : form.reference.trim(),
        notes: form.notes.trim() === '' ? null : form.notes.trim(),
      }),
    onSuccess: () => {
      toast.success(t('invoices.payments.recorded'))
      invalidateInvoices(qc, { invoiceId: invoice.id, jobOrderId: invoice.job_order_id })
      void qc.invalidateQueries({ queryKey: ['vessel-history'] })
      onOpenChange(false)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const fillHalf = () => {
    const val = Math.min(totalNum / 2, balanceDue)
    setForm((prev) => ({ ...prev, amount: Math.max(0, val).toFixed(2) }))
  }

  const fillFull = () => {
    setForm((prev) => ({ ...prev, amount: Math.max(0, balanceDue).toFixed(2) }))
  }

  const parsedAmount = Number(form.amount)
  const amountValid = Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= balanceDue + 0.001

  return (
    <Dialog open onOpenChange={onOpenChange} dirty={dirty}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('invoices.payments.recordPayment')}</DialogTitle>
          <DialogDescription>
            {invoice.display_number ?? invoice.id.slice(0, 8)} ·{' '}
            {t('invoices.balanceDue')}:{' '}
            <span className="font-semibold tabular-nums">
              {formatCurrencyAmount(invoice.currency, balanceDue)}
            </span>
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setErrors({})
            if (!amountValid) {
              setErrors({ amount: t('invoices.payments.invalidAmount') })
              return
            }
            save.mutate()
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="pay-date">{t('invoices.payments.paymentDate')} *</Label>
              <Input
                id="pay-date"
                type="date"
                required
                min="1900-01-01"
                max={today}
                aria-invalid={!!errors.paymentDate}
                value={form.paymentDate}
                onChange={(e) => setForm((f) => ({ ...f, paymentDate: e.target.value }))}
              />
              <FieldError message={errors.paymentDate} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="pay-amount">
                {t('invoices.payments.amount')} ({invoice.currency}) *
              </Label>
              <Input
                id="pay-amount"
                type="number"
                required
                min={0.01}
                max={balanceDue > 0 ? balanceDue : undefined}
                step="0.01"
                inputMode="decimal"
                aria-invalid={!!errors.amount}
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              />
              <FieldError message={errors.amount} />
            </div>
          </div>

          {/* Pintasan cepat 50% DP dan sisa tagihan penuh */}
          {balanceDue > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 rounded-full px-3 text-xs"
                onClick={fillHalf}
              >
                {t('invoices.payments.quick50')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 rounded-full px-3 text-xs"
                onClick={fillFull}
              >
                {t('invoices.payments.quickFull')}
              </Button>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="pay-bank">{t('invoices.payments.bankAccount')}</Label>
            <Select
              value={activeBankId || '__none__'}
              onValueChange={(v) => setForm((f) => ({ ...f, bankAccountId: v }))}
            >
              <SelectTrigger id="pay-bank" aria-invalid={!!errors.bankAccountId}>
                <SelectValue placeholder={t('invoices.payments.bankOptional')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t('invoices.noProforma')}</SelectItem>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.bank_name} · {a.account_number} ({a.currency})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={errors.bankAccountId} />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="pay-ref">{t('invoices.payments.reference')}</Label>
            <Input
              id="pay-ref"
              maxLength={120}
              aria-invalid={!!errors.reference}
              value={form.reference}
              onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
            />
            <FieldError message={errors.reference} />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="pay-notes">{t('common.notes')}</Label>
            <Textarea
              id="pay-notes"
              rows={2}
              aria-invalid={!!errors.notes}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
            <FieldError message={errors.notes} />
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
              className="rounded-full"
              disabled={save.isPending || !form.paymentDate || !amountValid}
            >
              {save.isPending ? t('common.saving') : t('invoices.payments.recordPayment')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ============================================================================
// 2. KOMPONEN UTAMA KARTU CICILAN (MAIN LEDGER CARD)
// ============================================================================

/**
 * Kartu Buku Besar Cicilan & Pembayaran untuk halaman detail invoice.
 */
export default function InvoicePaymentsCard({
  invoice,
  canIssue,
}: {
  invoice: Invoice
  canIssue: boolean
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [recordOpen, setRecordOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<InvoicePayment | null>(null)

  const totalNum = Number(invoice.total || 0)
  const paidNum = Number(
    invoice.paid_amount ?? (invoice.status === 'paid' ? invoice.total : 0),
  )
  const balanceNum =
    invoice.balance_due !== undefined
      ? Number(invoice.balance_due)
      : Math.max(0, totalNum - paidNum)
  const payments = invoice.payments ?? []
  const halfStr = (totalNum / 2).toFixed(2)

  const removePayment = useMutation({
    mutationFn: (payment: InvoicePayment) => api.delete(`/invoice-payments/${payment.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      invalidateInvoices(qc, { invoiceId: invoice.id, jobOrderId: invoice.job_order_id })
      void qc.invalidateQueries({ queryKey: ['vessel-history'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const columns: TableColumn<InvoicePayment>[] = [
    {
      key: 'date',
      header: t('invoices.payments.paymentDate'),
      className: 'whitespace-nowrap',
      render: (p) => (
        <span className="font-mono text-xs tabular-nums">{formatDate(p.payment_date)}</span>
      ),
    },
    {
      key: 'amount',
      header: `${t('invoices.payments.amount')} (${invoice.currency})`,
      align: 'right',
      className: 'whitespace-nowrap',
      render: (p) => (
        <span className="font-semibold tabular-nums">
          {formatCurrencyAmount(invoice.currency, p.amount)}
        </span>
      ),
    },
    {
      key: 'bank',
      header: t('invoices.payments.bankAccount'),
      render: (p) =>
        p.bank_account ? `${p.bank_account.bank_name} · ${p.bank_account.account_number}` : '—',
    },
    {
      key: 'reference',
      header: t('invoices.payments.reference'),
      render: (p) => (p.reference ? <span className="font-mono text-xs">{p.reference}</span> : '—'),
    },
    {
      key: 'notes',
      header: t('common.notes'),
      className: 'max-w-44 truncate',
      title: (p) => p.notes ?? undefined,
      render: (p) => p.notes ?? '—',
    },
    {
      key: 'recorder',
      header: t('invoices.payments.recordedBy'),
      render: (p) => p.recorder?.name ?? '—',
    },
  ]

  const actions: RowAction<InvoicePayment>[] =
    canIssue && invoice.status !== 'void'
      ? [
          {
            key: 'delete',
            label: t('common.delete'),
            icon: Trash2,
            destructive: true,
            onClick: setDeleteTarget,
          },
        ]
      : []

  const canRecordNew = canIssue && invoice.status === 'sent' && balanceNum > 0

  return (
    <Card className="rounded-2xl shadow-2xs" data-testid="invoice-payments-card">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Banknote className="size-4 text-muted-foreground" />
            {t('invoices.payments.title')}
          </CardTitle>
          <CardDescription className="mt-0.5 text-xs">
            {t('invoices.payments.subtitle')}
          </CardDescription>
        </div>

        {canRecordNew && (
          <Button
            type="button"
            size="sm"
            className="h-9 rounded-full px-4 gap-1.5 self-start sm:self-auto shadow-2xs"
            onClick={() => setRecordOpen(true)}
            data-testid="record-payment-btn"
          >
            <Plus className="size-4" />
            {t('invoices.payments.recordPayment')}
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Ringkasan Saldo Total / Dibayar / Sisa Tagihan */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5">
            <div className="text-xs text-muted-foreground">{t('invoices.total')}</div>
            <div className="mt-1 text-lg font-bold tabular-nums">
              {formatCurrencyAmount(invoice.currency, invoice.total)}
            </div>
          </div>

          <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5">
            <div className="text-xs text-muted-foreground">{t('invoices.paidAmount')}</div>
            <div
              className="mt-1 text-lg font-bold tabular-nums"
              data-testid="invoice-paid-amount"
            >
              {formatCurrencyAmount(invoice.currency, paidNum)}
            </div>
          </div>

          <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{t('invoices.balanceDue')}</span>
              {invoice.status === 'paid' && balanceNum <= 0 && (
                <Badge variant="secondary" className="text-[10px]">
                  {t('invoices.payments.paidInFull')}
                </Badge>
              )}
            </div>
            <div
              className="mt-1 text-lg font-bold tabular-nums"
              data-testid="invoice-balance-due"
            >
              {formatCurrencyAmount(invoice.currency, balanceNum)}
            </div>
          </div>
        </div>

        {invoice.status === 'draft' && (
          <Alert className="rounded-xl">
            <Info aria-hidden />
            <AlertDescription className="text-xs">
              {t('invoices.payments.draftCannotPay')}
            </AlertDescription>
          </Alert>
        )}

        {invoice.status === 'sent' && totalNum > 0 && balanceNum > 0 && (
          <div className="rounded-xl border border-border/70 bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
            {t('invoices.payments.dpGuide', {
              half: formatCurrencyAmount(invoice.currency, halfStr),
            })}
          </div>
        )}

        {invoice.status !== 'draft' && (
          <ResponsiveTable<InvoicePayment>
            rows={payments}
            rowKey={(p) => p.id}
            columns={columns}
            actions={actions}
            emptyText={t('invoices.payments.noPayments')}
          />
        )}
      </CardContent>

      <RecordPaymentDialog
        invoice={invoice}
        balanceDue={balanceNum}
        open={recordOpen}
        onOpenChange={setRecordOpen}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('invoices.payments.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('invoices.payments.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && removePayment.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
