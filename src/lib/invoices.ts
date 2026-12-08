/**
 * ============================================================================
 * @file invoices.ts
 * @description Mapping varian lencana status invoice/billing, pembentuk nama
 *              berkas PDF unduhan, dan invalidasi cache TanStack Query terkait.
 *
 * ALUR KERJA (INVOICE HELPERS FLOW):
 * 1. Memetakan `Invoice['status']` dan `BillingStatus` ke varian `<Badge>`.
 * 2. Menghasilkan nama file PDF standar yang sesuai dengan `content-disposition` API.
 * 3. `invalidateInvoices` menyegarkan seluruh query daftar, ringkasan, dan laporan.
 * ============================================================================
 */

import type { QueryClient } from '@tanstack/react-query'
import type { BillingStatus, Invoice } from '@/types'

// ============================================================================
// 1. PEMETAAN VARIAN STATUS (BADGE VARIANTS)
// ============================================================================

type Variant = 'outline' | 'default' | 'secondary' | 'destructive'

export const invoiceStatusVariant: Record<Invoice['status'], Variant> = {
  draft: 'outline',
  sent: 'default',
  paid: 'secondary',
  void: 'destructive',
}

export const billingStatusVariant: Record<BillingStatus, Variant> = {
  not_billed: 'outline',
  partial: 'default',
  full: 'secondary',
  paid: 'secondary',
}

// ============================================================================
// 2. NAMA BERKAS PDF & INVALIDASI CACHE (FILE NAMING & CACHE INVALIDATION)
// ============================================================================

/**
 * The name of the PDF download, the same one the API puts in its `content-disposition`: the number with each `/`
 * turned into `-`, or a draft's short id when it has no number yet.
 */
export function invoiceFileName(invoice: Pick<Invoice, 'id' | 'display_number'>): string {
  const base = invoice.display_number
    ? invoice.display_number.replace(/[/\\]/g, '-')
    : `invoice-draft-${invoice.id.slice(0, 8)}`
  return `${base}.pdf`
}

/**
 * After any invoice write the screens that show invoices, the job order's billing and the money reports are stale.
 * `['invoices']` also covers the list's job-order lookups; `['invoice', id]` the detail page and its activity feed.
 */
export function invalidateInvoices(qc: QueryClient, ids: { invoiceId?: string; jobOrderId?: string } = {}): void {
  void qc.invalidateQueries({ queryKey: ['invoices'] })
  if (ids.invoiceId) void qc.invalidateQueries({ queryKey: ['invoice', ids.invoiceId] })
  void qc.invalidateQueries({
    queryKey: ids.jobOrderId ? ['billing-summary', ids.jobOrderId] : ['billing-summary'],
  })
  void qc.invalidateQueries({ queryKey: ['job-orders'] })
  void qc.invalidateQueries({ queryKey: ['dashboard'] })
  // The money screens read invoices too, and the client keeps their answer for a minute.
  void qc.invalidateQueries({ queryKey: ['executive-dashboard'] })
  void qc.invalidateQueries({ queryKey: ['revenue'] })
  void qc.invalidateQueries({ queryKey: ['profit'] })
}
