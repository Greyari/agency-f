/**
 * ============================================================================
 * @file RevenuePage.tsx
 * @description Halaman laporan pendapatan & profitabilitas: ringkasan per mata
 *              uang, rincian per klien, serta rincian laba per kategori baris
 *              (kolom biaya & laba hanya tampil jika memiliki izin `costs.view`).
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Filter Rentang Tanggal: Mengelola input `from` dan `to` sebagai parameter
 *    query `/reports/revenue` dan `/reports/profit`.
 * 2. Kartu Ringkasan Mata Uang: Menampilkan metrik invoiced, outstanding, dan
 *    paid per mata uang pada kartu `rounded-2xl` dengan angka `tabular-nums`.
 * 3. Tabel Responsif: Menggunakan `<ResponsiveTable>` untuk daftar per klien
 *    dan daftar profitabilitas per kategori agar rapi di desktop & mobile.
 * ============================================================================
 */

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { RotateCcw } from 'lucide-react'
import { api } from '@/api/client'
import { formatCurrencyAmount } from '@/lib/format'
import { useCan } from '@/store/auth'
import PageHeader from '@/components/PageHeader'
import ResponsiveTable, { type TableColumn } from '@/components/ResponsiveTable'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

// ============================================================================
// 1. DEFINISI TIPE DATA (TYPES)
// ============================================================================

interface CurrencyRow {
  currency: string
  invoices: number
  invoiced: string
  outstanding: string
  paid: string
}

interface ClientRow {
  client: string
  currency: string
  invoiced: string
  outstanding: string
  paid: string
}

interface ProfitRow {
  category: string
  /** Flag penanda baris diskon (bukan nama, karena kategori asli bisa bernama Discount). */
  is_discount: boolean
  currency: string
  total_amount: string
  /** Tidak dikirim API (undefined) tanpa izin `costs.view`. */
  total_cost?: string
  profit?: string
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Laporan pendapatan per mata uang/klien serta profitabilitas per kategori invoice.
 */
export default function RevenuePage() {
  // --- A. State & Query Laporan ---
  const { t } = useTranslation()
  const canSeeCost = useCan('costs.view')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  // [Tahap 1] Muat data pendapatan per mata uang & klien
  const revenueQuery = useQuery({
    queryKey: ['revenue', { from, to }],
    queryFn: async () =>
      (
        await api.get<{ byCurrency: CurrencyRow[]; byClient: ClientRow[] }>('/reports/revenue', {
          params: { from: from || undefined, to: to || undefined },
        })
      ).data,
  })

  // [Tahap 2] Muat data profitabilitas per kategori
  const profitQuery = useQuery({
    queryKey: ['profit', { from, to }],
    queryFn: async () =>
      (
        await api.get<{ data: ProfitRow[] }>('/reports/profit', {
          params: { from: from || undefined, to: to || undefined },
        })
      ).data,
  })

  const byCurrency = revenueQuery.data?.byCurrency ?? []
  const byClient = revenueQuery.data?.byClient ?? []
  const byCategory = profitQuery.data?.data ?? []

  // --- B. Definisi Kolom Tabel ---
  const clientColumns: TableColumn<ClientRow>[] = [
    {
      key: 'client',
      header: t('reports.client'),
      render: (r) => <span className="font-medium">{r.client}</span>,
    },
    {
      key: 'currency',
      header: t('invoices.currency'),
      render: (r) => <span className="font-mono text-xs">{r.currency}</span>,
    },
    {
      key: 'invoiced',
      header: t('reports.invoiced'),
      align: 'right',
      render: (r) => (
        <span className="tabular-nums">{formatCurrencyAmount(r.currency, r.invoiced)}</span>
      ),
    },
    {
      key: 'outstanding',
      header: t('reports.outstanding'),
      align: 'right',
      render: (r) => (
        <span className="font-medium text-amber-600 dark:text-amber-400 tabular-nums">
          {formatCurrencyAmount(r.currency, r.outstanding)}
        </span>
      ),
    },
    {
      key: 'paid',
      header: t('reports.paid'),
      align: 'right',
      render: (r) => (
        <span className="font-medium text-success tabular-nums">
          {formatCurrencyAmount(r.currency, r.paid)}
        </span>
      ),
    },
  ]

  const profitColumns: TableColumn<ProfitRow>[] = [
    {
      key: 'category',
      header: t('reports.category'),
      render: (r) => (
        <span className="font-medium">{r.is_discount ? t('reports.discount') : r.category}</span>
      ),
    },
    {
      key: 'currency',
      header: t('reports.currency'),
      render: (r) => <span className="font-mono text-xs">{r.currency}</span>,
    },
    {
      key: 'total_amount',
      header: t('reports.totalAmount'),
      align: 'right',
      render: (r) => (
        <span className="tabular-nums">{formatCurrencyAmount(r.currency, r.total_amount)}</span>
      ),
    },
    ...(canSeeCost
      ? [
          {
            key: 'total_cost',
            header: t('reports.totalCost'),
            align: 'right' as const,
            render: (r: ProfitRow) => (
              <span className="text-destructive tabular-nums">
                {r.total_cost === undefined ? '—' : formatCurrencyAmount(r.currency, r.total_cost)}
              </span>
            ),
          } satisfies TableColumn<ProfitRow>,
          {
            key: 'profit',
            header: t('reports.profit'),
            align: 'right' as const,
            render: (r: ProfitRow) => (
              <span className="font-semibold text-success tabular-nums">
                {r.profit === undefined ? '—' : formatCurrencyAmount(r.currency, r.profit)}
              </span>
            ),
          } satisfies TableColumn<ProfitRow>,
        ]
      : []),
  ]

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="space-y-6">
      {/* Header Halaman */}
      <PageHeader
        breadcrumbs={[{ label: t('reports.revenueTitle') }]}
        title={t('reports.revenueTitle')}
        subtitle={t('reports.revenueSubtitle')}
      />

      {/* Bar Filter Rentang Tanggal */}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-2xs">
        <div className="grid gap-1.5">
          <Label htmlFor="rev-from" className="text-xs">
            {t('reports.from')}
          </Label>
          <Input
            id="rev-from"
            type="date"
            max={to || undefined}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rev-to" className="text-xs">
            {t('reports.to')}
          </Label>
          <Input
            id="rev-to"
            type="date"
            min={from || undefined}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        {(from || to) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-full gap-1.5"
            onClick={() => {
              setFrom('')
              setTo('')
            }}
          >
            <RotateCcw className="size-3.5" />
            {t('audit.clear')}
          </Button>
        )}
      </div>

      {/* Kartu Ringkasan per Mata Uang */}
      {revenueQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {byCurrency.map((c) => (
            <Card key={c.currency} className="rounded-2xl shadow-2xs">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm font-semibold">
                  <span className="font-mono">{c.currency}</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {t('reports.invoiceCount')}: {c.invoices}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{t('reports.invoiced')}</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrencyAmount(c.currency, c.invoiced)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{t('reports.outstanding')}</span>
                  <span className="font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                    {formatCurrencyAmount(c.currency, c.outstanding)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{t('reports.paid')}</span>
                  <span className="font-medium text-success tabular-nums">
                    {formatCurrencyAmount(c.currency, c.paid)}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
          {byCurrency.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
          )}
        </div>
      )}

      {/* Bagian Pendapatan per Klien */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t('reports.byClient')}</h2>
        <ResponsiveTable<ClientRow>
          rows={byClient}
          rowKey={(r) => `${r.client}-${r.currency}`}
          columns={clientColumns}
          isLoading={revenueQuery.isLoading}
          isError={revenueQuery.isError}
          onRetry={() => void revenueQuery.refetch()}
          emptyText={t('common.noData')}
        />
      </section>

      {/* Bagian Profitabilitas per Kategori */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">{t('reports.profitTitle')}</h2>
        <ResponsiveTable<ProfitRow>
          rows={byCategory}
          rowKey={(r) => `${r.is_discount ? 'discount' : r.category}-${r.currency}`}
          columns={profitColumns}
          rowTestId={() => 'profit-row'}
          isLoading={profitQuery.isLoading}
          isError={profitQuery.isError}
          onRetry={() => void profitQuery.refetch()}
          emptyText={t('common.noData')}
        />
      </section>
    </div>
  )
}
