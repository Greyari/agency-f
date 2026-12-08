/**
 * ============================================================================
 * @file ExecutiveDashboardPage.tsx
 * @description Halaman dasbor eksekutif (Enterprise Bento Layout) untuk
 *              memantau ringkasan operasional dan grafik laba bulanan per mata
 *              uang (`IDR`, `USD`, `SGD`) tanpa menjumlahkan lintas mata uang.
 *
 * ALUR KERJA (EXECUTIVE ANALYTICS FLOW):
 * 1. Memeriksa kapabilitas `costs.view` untuk menentukan visibilitas grafik laba.
 * 2. Mengambil data dari `GET /dashboard/executive` melalui TanStack Query.
 * 3. Mengelompokkan baris `profitPerMonth` berdasarkan mata uang (`CURRENCY_ORDER`).
 * 4. Merender 4 kartu KPI Bento (`rounded-2xl`) serta kartu grafik Recharts
 *    responsif yang kompatibel dengan Light & Dark Mode.
 * ============================================================================
 */

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Anchor,
  ArrowUpRight,
  BarChart3,
  Coins,
  ReceiptText,
  RefreshCw,
  TrendingUp,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '@/api/client'
import { formatMoney } from '@/lib/format'
import { useCan } from '@/store/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

const CURRENCY_ORDER = ['IDR', 'USD', 'SGD'] as const
const CURRENCY_COLOR: Record<string, string> = {
  IDR: 'var(--chart-3)',
  USD: 'var(--chart-1)',
  SGD: 'var(--chart-2)',
}

interface ProfitData {
  month: string
  currency: string
  profit: number
}

interface ExecStats {
  activeJobOrders: number
  unpaidInvoices: number
  /** Absent altogether (not empty) without costs.view: the figure is revenue minus cost. */
  profitPerMonth?: ProfitData[]
}

// ============================================================================
// 2. KOMPONEN UTAMA (EXECUTIVE DASHBOARD PAGE)
// ============================================================================

/**
 * Menampilkan ringkasan eksekutif serta grafik profit bulanan terpisah per mata uang.
 */
export default function ExecutiveDashboardPage() {
  // --- A. State, Kapabilitas & Pengambilan Data ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const canSeeCost = useCan('costs.view')

  // [Tahap 1] Ambil data metrik eksekutif dan profitPerMonth dari API
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['executive-dashboard'],
    queryFn: async () => (await api.get<ExecStats>('/dashboard/executive')).data,
  })

  // --- B. Agregasi Grafik Per Mata Uang ---
  // [Tahap 2] Pisahkan grafik per mata uang karena skala nominal IDR/USD/SGD berbeda jauh
  const byCurrency = new Map<string, { month: string; profit: number }[]>()
  for (const row of data?.profitPerMonth ?? []) {
    const rows = byCurrency.get(row.currency) ?? []
    rows.push({ month: row.month, profit: Number(row.profit) })
    byCurrency.set(row.currency, rows)
  }
  const charts = CURRENCY_ORDER.filter((c) => byCurrency.has(c)).map((c) => ({
    currency: c,
    rows: byCurrency.get(c)!,
  }))
  const totalChartPeriods = charts.reduce((sum, ch) => sum + ch.rows.length, 0)

  // --- C. Render Bento Layout ---
  return (
    <div className="space-y-6">
      {/* Header Row + Pill Quick Navigation */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
            {t('executive.title')}
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {t('executive.subtitle')}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            className="h-9 gap-1.5 rounded-full px-4 text-xs font-semibold"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-gold-text ${isFetching ? 'animate-spin' : ''}`} />
            {t('common.retry', isId ? 'Muat Ulang' : 'Refresh')}
          </Button>
          <Button
            asChild
            size="sm"
            className="h-9 gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
          >
            <Link to="/reports/revenue">
              <TrendingUp className="h-3.5 w-3.5" />
              {t('nav.revenue')}
            </Link>
          </Button>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 rounded-full px-4 text-xs font-semibold"
          >
            <Link to="/invoices">
              <ReceiptText className="h-3.5 w-3.5 text-gold-text" />
              {t('nav.invoices')}
            </Link>
          </Button>
        </div>
      </div>

      {/* Row 1: 4 Bento KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="gold-hero-gradient relative overflow-hidden rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold opacity-95">
              {t('executive.activeJobOrders')}
            </span>
            <Link
              to="/job-orders?status=ongoing"
              aria-label={t('executive.activeJobOrders')}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#1f1a10] shadow-2xs transition-transform hover:scale-105"
            >
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight tabular-nums">
            {data?.activeJobOrders ?? '—'}
          </p>
          <p className="mt-3 flex items-center gap-1.5 truncate text-xs font-medium opacity-85">
            <Anchor className="h-3.5 w-3.5 shrink-0" />
            <span>{isId ? 'Enquiry & sedang berjalan' : 'Enquiries & vessels attending'}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground/85">
              {t('executive.unpaidInvoices')}
            </span>
            <Link
              to="/invoices?status=sent"
              aria-label={t('executive.unpaidInvoices')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-foreground/80 transition-colors hover:bg-accent"
            >
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight text-amber-600 tabular-nums dark:text-amber-400">
            {data?.unpaidInvoices ?? '—'}
          </p>
          <p className="mt-3 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <ReceiptText className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{isId ? 'Status terkirim menunggu bayar' : 'Sent invoices awaiting settlement'}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground/85">
              {isId ? 'Mata Uang Aktif' : 'Tracked Currencies'}
            </span>
            <Link
              to="/reports/revenue"
              aria-label={t('nav.revenue')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-foreground/80 transition-colors hover:bg-accent"
            >
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight text-foreground tabular-nums">
            {canSeeCost ? charts.length : '—'}
          </p>
          <p className="mt-3 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <Coins className="h-3.5 w-3.5 shrink-0 text-gold-text" />
            <span>{isId ? 'Terpisah per mata uang' : 'Separated per currency'}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground/85">
              {isId ? 'Periode Tercatat' : 'Reported Periods'}
            </span>
            <button
              type="button"
              onClick={() => void refetch()}
              aria-label={isId ? 'Segarkan' : 'Refresh'}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-foreground/80 transition-colors hover:bg-accent"
            >
              <BarChart3 className="h-4 w-4 text-gold-text" />
            </button>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight text-foreground tabular-nums">
            {canSeeCost ? totalChartPeriods : '—'}
          </p>
          <p className="mt-3 truncate text-xs text-muted-foreground">
            {isId ? 'Bulan dengan catatan laba' : 'Currency-month profit series'}
          </p>
        </div>
      </div>

      {/* Row 2: Grafik Laba Bulanan Per Mata Uang */}
      {canSeeCost && isLoading && (
        <Card className="rounded-2xl border-border shadow-2xs">
          <CardContent className="flex h-[300px] items-center justify-center p-6">
            <div className="w-full space-y-3">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-[220px] w-full rounded-xl" />
            </div>
          </CardContent>
        </Card>
      )}

      {canSeeCost && !isLoading && charts.length === 0 && (
        <Card className="rounded-2xl border-border shadow-2xs">
          <CardContent className="flex h-[300px] items-center justify-center text-sm text-muted-foreground">
            {t('executive.noProfit')}
          </CardContent>
        </Card>
      )}

      {canSeeCost && charts.length > 0 && (
        <div className="grid grid-cols-1 gap-4">
          {charts.map(({ currency, rows }) => (
            <Card key={currency} className="rounded-2xl border-border shadow-2xs">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-base font-semibold">
                  {t('executive.profitPerMonth', { currency })}
                </CardTitle>
                <span className="rounded-full border border-gold-300/70 bg-gold-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-gold-text dark:border-gold-700/50 dark:bg-gold-900/30">
                  {currency}
                </span>
              </CardHeader>
              <CardContent>
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={rows} margin={{ top: 20, right: 24, left: 12, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                      <XAxis dataKey="month" className="text-xs fill-muted-foreground" />
                      {/* Wide enough for IDR amounts in the hundreds of millions. */}
                      <YAxis
                        width={110}
                        tickFormatter={(v: number) => v.toLocaleString()}
                        className="text-xs fill-muted-foreground"
                      />
                      <Tooltip
                        formatter={(v) => formatMoney(currency, Number(v))}
                        contentStyle={{
                          backgroundColor: 'var(--popover)',
                          borderColor: 'var(--border)',
                          borderRadius: '0.75rem',
                          color: 'var(--popover-foreground)',
                        }}
                      />
                      <Bar
                        dataKey="profit"
                        name={currency}
                        fill={CURRENCY_COLOR[currency] ?? 'var(--chart-1)'}
                        radius={[8, 8, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
