/**
 * ============================================================================
 * @file DashboardPage.tsx
 * @description Halaman beranda operasional (Enterprise Bento Dashboard) dengan
 *              palet Standard Monochrome Black & White serta data live dari API
 *              `/dashboard` dan antrean `/job-orders`:
 *              - Header ringkas dengan tombol aksi cepat berbentuk pill
 *              - Row 1: 4 kartu KPI (`rounded-2xl`, 1 kartu hero monokrom + 3 metrik)
 *              - Row 2 (12-col Bento): Grafik Batang Pill antrean, Ringkasan Antrean,
 *                Semi-Circle Gauge kesiapan penagihan, & Jam Operasional Wave Card
 *              - Row 3 (Full Width): Daftar Job Order prioritas berbasis `<ResponsiveTable>`
 *
 * ALUR KERJA (DASHBOARD DATA FLOW):
 * 1. Mengambil ringkasan metrik operasional via `GET /dashboard` (TanStack Query).
 * 2. Mengambil daftar job order sesuai tab status aktif (`ongoing`/`appointed`/`enquiry`/`departed`)
 *    melalui `GET /job-orders` dengan pencarian lokal/server.
 * 3. Merender Bento Grid responsif beserta tabel/kartu mobile dan navigasi detail.
 * ============================================================================
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Anchor,
  ArrowUpRight,
  Building2,
  Eye,
  FileClock,
  FileWarning,
  Layers,
  ReceiptText,
  RefreshCw,
  Search,
  Ship,
} from 'lucide-react'
import { api } from '@/api/client'
import { formatDate } from '@/lib/format'
import { picNames } from '@/lib/jobOrders'
import { useAuthStore } from '@/store/auth'
import type { DashboardCounts, JobOrder, Paginated } from '@/types'
import BillingStatusBadge from '@/components/BillingStatusBadge'
import PageHeader from '@/components/PageHeader'
import ResponsiveTable, {
  type RowAction,
  type TableColumn,
} from '@/components/ResponsiveTable'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { QueryError } from '@/components/ui/query-error'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES & CONSTANTS)
// ============================================================================

/** Ringkasan metrik dari endpoint `GET /dashboard`. */
type Stats = DashboardCounts

/** Titik data batang untuk grafik ringkasan pipeline operasional. */
interface PipelinePoint {
  key: string
  label: string
  shortLabel: string
  value: number
  to: string
}

const QUEUE_TONES = [
  'border-gold-300/80 bg-gold-100 text-gold-text dark:border-gold-700/50 dark:bg-gold-900/30',
  'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300',
  'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300',
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300',
]

// ============================================================================
// 2. SUB-KOMPONEN VISUAL BENTO (BENTO WIDGETS)
// ============================================================================

/**
 * Grafik batang pill untuk memvisualisasikan distribusi antrean operasional.
 */
function PipelinePillBarChart({
  points,
  isId,
}: {
  points: PipelinePoint[]
  isId: boolean
}) {
  const maxVal = Math.max(4, ...points.map((p) => p.value))
  const peakIdx = points.reduce(
    (best, p, idx, arr) => (p.value > (arr[best]?.value ?? -1) ? idx : best),
    0,
  )
  const totalCount = points.reduce((sum, p) => sum + p.value, 0)

  return (
    <div className="flex flex-1 flex-col justify-between space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-foreground/80">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-gradient-to-b from-gold-700 to-gold-400" />
            <span>{isId ? 'Antrean Aktif' : 'Active Queue'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-muted-foreground/60 bg-muted" />
            <span>{isId ? 'Kosong (0)' : 'Empty (0)'}</span>
          </span>
        </div>
        <span className="text-[11px] font-medium text-muted-foreground">
          {isId ? 'Total indikator' : 'Total signals'}:{' '}
          <strong className="font-mono text-foreground tabular-nums">{totalCount}</strong>
        </span>
      </div>

      <div className="grid grid-cols-4 items-end gap-2 pt-7 sm:grid-cols-7 sm:gap-3">
        {points.map((p, idx) => {
          const isEmpty = p.value === 0
          const isPeak = idx === peakIdx && p.value > 0
          const heightPct = isEmpty ? 8 : Math.max(22, Math.round((p.value / maxVal) * 100))

          const barGradient = isPeak
            ? 'bg-gradient-to-b from-gold-800 via-gold-600 to-gold-500 shadow-sm'
            : idx % 2 === 1
              ? 'bg-gradient-to-b from-gold-600 to-gold-400'
              : 'bg-gradient-to-b from-gold-500 to-gold-300'

          return (
            <Link
              key={p.key}
              to={p.to}
              title={`${p.label}: ${p.value}`}
              className="group flex flex-col items-center gap-2"
            >
              <div className="relative flex h-44 w-full items-end justify-center">
                {isPeak && (
                  <div
                    className="pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center"
                    style={{ bottom: `calc(${heightPct}% + 4px)` }}
                  >
                    <span className="whitespace-nowrap rounded-md border border-gold-300 bg-gold-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold-900 shadow-2xs dark:border-gold-700 dark:bg-gold-900/60 dark:text-gold-200">
                      {p.value}
                    </span>
                    <span className="-mt-0.5 h-1.5 w-1.5 rounded-full border border-gold-700 bg-card" />
                  </div>
                )}

                {isEmpty && (
                  <span
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 font-mono text-[10px] text-muted-foreground"
                    style={{ bottom: `calc(${heightPct}% + 4px)` }}
                  >
                    0
                  </span>
                )}

                <div
                  className={`flex w-full max-w-[44px] items-start justify-center overflow-hidden rounded-full pt-2 transition-all duration-300 group-hover:opacity-90 ${
                    isEmpty
                      ? 'border border-dashed border-border bg-muted/60'
                      : barGradient
                  }`}
                  style={{ height: `${heightPct}%` }}
                >
                  {!isEmpty && (
                    <span className="font-mono text-[10px] font-bold text-primary-foreground drop-shadow-2xs tabular-nums">
                      {p.value}
                    </span>
                  )}
                </div>
              </div>

              <div className="text-center leading-tight">
                <p className="truncate text-[11px] font-semibold text-foreground/85">
                  {p.shortLabel}
                </p>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Semi-circle gauge untuk memantau rasio kapal berangkat yang sudah ditagih.
 */
function BillingReadinessSemiGauge({
  departedThisMonth,
  uninvoiced,
  ongoing,
  isId,
}: {
  departedThisMonth: number
  uninvoiced: number
  ongoing: number
  isId: boolean
}) {
  const invoicedDeparted = Math.max(0, departedThisMonth - uninvoiced)
  const totalBase = departedThisMonth + ongoing
  const rate =
    departedThisMonth > 0
      ? Math.min(100, Math.round((invoicedDeparted / departedThisMonth) * 100))
      : ongoing > 0
        ? 0
        : 100

  const radius = 72
  const halfCirc = Math.PI * radius
  const invoicedArc = totalBase > 0 ? (invoicedDeparted / Math.max(1, departedThisMonth)) * halfCirc : 0
  const uninvoicedArc =
    departedThisMonth > 0 ? (uninvoiced / Math.max(1, departedThisMonth)) * halfCirc : 0

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-2xs">
      <h2 className="text-sm font-semibold text-foreground">
        {isId ? 'Kesiapan Penagihan Bulan Ini' : 'Monthly Billing Coverage'}
      </h2>

      <div className="my-1 flex flex-col items-center">
        <svg viewBox="0 0 200 108" className="w-full max-w-[205px] overflow-visible">
          <path
            d="M 28 92 A 72 72 0 0 1 172 92"
            fill="none"
            stroke="currentColor"
            strokeWidth="16"
            strokeLinecap="round"
            className="text-muted"
          />
          {uninvoicedArc > 0 && (
            <path
              d="M 28 92 A 72 72 0 0 1 172 92"
              fill="none"
              stroke="var(--gold-300)"
              strokeWidth="16"
              strokeLinecap="round"
              strokeDasharray={`${Math.min(halfCirc, invoicedArc + uninvoicedArc)} ${halfCirc}`}
            />
          )}
          {invoicedArc > 0 && (
            <path
              d="M 28 92 A 72 72 0 0 1 172 92"
              fill="none"
              stroke="var(--gold-500)"
              strokeWidth="16"
              strokeLinecap="round"
              strokeDasharray={`${Math.min(halfCirc, invoicedArc)} ${halfCirc}`}
            />
          )}
          <text
            x="100"
            y="78"
            textAnchor="middle"
            className="fill-foreground font-mono text-[26px] font-bold"
          >
            {rate}%
          </text>
          <text
            x="100"
            y="96"
            textAnchor="middle"
            className="fill-muted-foreground text-[10px] font-medium"
          >
            {isId ? 'Berangkat Tertagih' : 'Departed Invoiced'}
          </text>
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-gold-500" />
          {isId ? 'Tertagih' : 'Invoiced'} ({invoicedDeparted})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-gold-300" />
          {isId ? 'Belum' : 'Uninvoiced'} ({uninvoiced})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-muted-foreground/40" />
          {isId ? 'Berjalan' : 'Ongoing'} ({ongoing})
        </span>
      </div>
    </div>
  )
}

/**
 * Kartu jam server live dengan aksen gelombang emas obsidian dan tombol muat ulang.
 */
function ServerClockWaveCard({
  isId,
  locale,
  onRefresh,
  isFetching,
}: {
  isId: boolean
  locale: string
  onRefresh: () => void
  isFetching: boolean
}) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const pad = (n: number) => String(n).padStart(2, '0')
  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  const dateStr = now.toLocaleDateString(locale, {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  return (
    <div className="relative flex min-h-[168px] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-700 p-4 text-white shadow-sm dark:from-zinc-950 dark:via-zinc-900 dark:to-zinc-800 sm:p-5">
      <svg
        viewBox="0 0 320 200"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-40"
        aria-hidden="true"
      >
        <path
          d="M-40 165 C 40 95, 120 190, 210 105 C 270 50, 310 80, 360 25"
          fill="none"
          stroke="rgba(244,244,245,0.28)"
          strokeWidth="1.4"
        />
        <path
          d="M-40 190 C 50 115, 140 205, 230 120 C 290 65, 320 105, 360 50"
          fill="none"
          stroke="rgba(212,212,216,0.25)"
          strokeWidth="1.2"
        />
        <circle cx="285" cy="30" r="85" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
      </svg>

      <div className="relative z-10 flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-300">
          {isId ? 'Waktu Operasional' : 'Operations Clock'}
        </span>
        <span className="rounded-full border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-100">
          LIVE
        </span>
      </div>

      <div className="relative z-10 my-2 text-center">
        <div className="font-mono text-3xl font-bold tracking-wider text-white drop-shadow-xs tabular-nums">
          {timeStr}
        </div>
        <p className="mt-0.5 text-[11px] text-zinc-300">{dateStr}</p>
      </div>

      <div className="relative z-10 flex items-center justify-center pt-1">
        <button
          type="button"
          onClick={() => {
            setNow(new Date())
            onRefresh()
          }}
          title={isId ? 'Segarkan Data' : 'Refresh Data'}
          aria-label={isId ? 'Segarkan Data' : 'Refresh Data'}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-900 shadow-sm transition-transform hover:scale-105 hover:bg-zinc-200 active:scale-95"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </div>
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (DASHBOARD PAGE)
// ============================================================================

/**
 * Halaman dashboard operasional utama dalam tata letak Enterprise Bento Grid.
 */
export default function DashboardPage() {
  // --- A. State, Store & Translasi ---
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const isId = i18n.language?.startsWith('id')
  const locale = isId ? 'id-ID' : 'en-US'

  const [queueTab, setQueueTab] = useState<'ongoing' | 'appointed' | 'enquiry' | 'departed'>(
    'ongoing',
  )
  const [search, setSearch] = useState('')
  const watchlistRef = useRef<HTMLElement | null>(null)

  // --- B. Pengambilan Data API ---
  // [Tahap 1] Ambil ringkasan metrik KPI dari /dashboard
  const { data, isFetching, refetch: refetchStats } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => (await api.get<Stats>('/dashboard')).data,
  })

  // [Tahap 2] Ambil daftar job order prioritas sesuai tab status aktif
  const {
    data: jobsData,
    isLoading: jobsLoading,
    isError: jobsError,
    refetch: refetchJobs,
  } = useQuery({
    queryKey: ['job-orders', { status: queueTab, page: 1, search, dashboard: true }],
    queryFn: async () =>
      (
        await api.get<Paginated<JobOrder>>('/job-orders', {
          params: { status: queueTab, page: 1, perPage: 6, search: search || undefined },
        })
      ).data,
  })

  const queueRows = useMemo(() => (jobsData?.data ?? []).slice(0, 6), [jobsData])

  // --- C. Data Derivasi Bento ---
  const pipelinePoints: PipelinePoint[] = useMemo(
    () => [
      {
        key: 'enquiries',
        label: t('dashboard.enquiries'),
        shortLabel: t('board.enquiry'),
        value: data?.enquiries ?? 0,
        to: '/job-orders?status=enquiry',
      },
      {
        key: 'appointed',
        label: t('dashboard.appointed'),
        shortLabel: t('board.appointed'),
        value: data?.appointed ?? 0,
        to: '/job-orders?status=appointed',
      },
      {
        key: 'ongoing',
        label: t('dashboard.ongoing'),
        shortLabel: t('board.ongoing'),
        value: data?.ongoing ?? 0,
        to: '/job-orders?status=ongoing',
      },
      {
        key: 'departed',
        label: t('dashboard.departed'),
        shortLabel: t('board.departed'),
        value: data?.departedThisMonth ?? 0,
        to: '/job-orders?status=departed',
      },
      {
        key: 'uninvoiced',
        label: t('dashboard.uninvoiced'),
        shortLabel: isId ? 'Blm Tagih' : 'Uninvoiced',
        value: data?.uninvoiced ?? 0,
        to: '/job-orders?status=departed',
      },
      {
        key: 'unpaid',
        label: t('dashboard.unpaid'),
        shortLabel: isId ? 'Blm Lunas' : 'Unpaid',
        value: data?.unpaidInvoices ?? 0,
        to: '/invoices?status=sent',
      },
      {
        key: 'draft',
        label: t('dashboard.draft'),
        shortLabel: t('invoices.draftShort'),
        value: data?.draftInvoices ?? 0,
        to: '/invoices?status=draft',
      },
    ],
    [data, isId, t],
  )

  const queueHighlights = useMemo(
    () => [
      {
        key: 'appointed',
        label: t('dashboard.appointed'),
        value: data?.appointed,
        to: '/job-orders?status=appointed',
        icon: Anchor,
      },
      {
        key: 'uninvoiced',
        label: t('dashboard.uninvoiced'),
        value: data?.uninvoiced,
        to: '/job-orders?status=departed',
        icon: FileWarning,
      },
      {
        key: 'unpaid',
        label: t('dashboard.unpaid'),
        value: data?.unpaidInvoices,
        to: '/invoices?status=sent',
        icon: ReceiptText,
      },
      {
        key: 'draft',
        label: t('dashboard.draft'),
        value: data?.draftInvoices,
        to: '/invoices?status=draft',
        icon: FileClock,
      },
    ],
    [data, t],
  )

  const jumpToQueue = (tab: 'ongoing' | 'appointed' | 'enquiry' | 'departed') => {
    setQueueTab(tab)
    watchlistRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const handleRefreshAll = () => {
    void refetchStats()
    void refetchJobs()
  }

  // --- D. Konfigurasi Kolom Tabel Prioritas ---
  const columns: TableColumn<JobOrder>[] = [
    {
      key: 'jo_number',
      header: t('board.joNumber'),
      className: 'w-44 whitespace-nowrap',
      render: (jo) => (
        <Link
          to={`/job-orders/${jo.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-mono text-xs font-semibold text-gold-text underline-offset-2 hover:underline"
        >
          {jo.jo_number}
        </Link>
      ),
    },
    {
      key: 'vessel',
      header: t('board.vessel'),
      render: (jo) => (
        <span className="font-medium text-foreground">
          {jo.vessel_name}
          {jo.vessel?.flag && (
            <span className="ml-1 text-xs text-muted-foreground">({jo.vessel.flag})</span>
          )}
        </span>
      ),
      title: (jo) => jo.vessel_name,
    },
    {
      key: 'client',
      header: t('board.client'),
      render: (jo) => (
        <span className="text-muted-foreground">{jo.owner_name ?? '—'}</span>
      ),
    },
    {
      key: 'eta',
      header: t('board.eta'),
      className: 'w-28 whitespace-nowrap',
      render: (jo) => <span className="font-mono text-xs">{formatDate(jo.eta)}</span>,
    },
    {
      key: 'pic',
      header: t('board.pic'),
      render: (jo) => <span className="text-xs text-muted-foreground">{picNames(jo)}</span>,
    },
    {
      key: 'billing',
      header: t('board.billing'),
      className: 'w-32',
      render: (jo) => <BillingStatusBadge status={jo.billing_status} />,
    },
  ]

  const actions: RowAction<JobOrder>[] = [
    {
      key: 'view',
      label: t('board.details'),
      icon: Eye,
      onClick: (jo) => navigate(`/job-orders/${jo.id}`),
    },
  ]

  // --- E. Render Bento Dashboard ---
  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: t('nav.dashboard') }]}
        title={t('dashboard.welcome', { name: user?.name })}
        subtitle={t('dashboard.intro')}
        actions={
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              asChild
              size="sm"
              className="h-9 gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
            >
              <Link to="/job-orders">
                <Anchor className="h-3.5 w-3.5" />
                {t('nav.board')}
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
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 rounded-full px-4 text-xs font-semibold"
            >
              <Link to="/clients">
                <Building2 className="h-3.5 w-3.5 text-gold-text" />
                {t('nav.clients')}
              </Link>
            </Button>
          </div>
        }
      />

      {/* Row 1: 4 Bento KPI Cards (1 Hero Monochrome Card + 3 Crisp Metric Cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="gold-hero-gradient relative overflow-hidden rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold opacity-95">
              {t('dashboard.ongoing')}
            </span>
            <Link
              to="/job-orders?status=ongoing"
              aria-label={t('dashboard.ongoing')}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-background text-foreground shadow-2xs transition-transform hover:scale-105"
            >
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight tabular-nums">
            {data?.ongoing ?? '—'}
          </p>
          <p className="mt-3 truncate text-xs font-medium opacity-85">
            {t('dashboard.appointed')}: {data?.appointed ?? '—'} · {t('dashboard.enquiries')}:{' '}
            {data?.enquiries ?? '—'}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground/85">
              {t('dashboard.appointed')}
            </span>
            <button
              type="button"
              onClick={() => jumpToQueue('appointed')}
              aria-label={t('dashboard.appointed')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-foreground/80 transition-colors hover:bg-accent"
            >
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight text-foreground tabular-nums">
            {data?.appointed ?? '—'}
          </p>
          <p className="mt-3 truncate text-xs text-muted-foreground">
            <Link to="/job-orders?status=enquiry" className="text-gold-text hover:underline">
              {t('board.enquiry')} ({data?.enquiries ?? '—'}) →
            </Link>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground/85">
              {t('dashboard.departed')}
            </span>
            <button
              type="button"
              onClick={() => jumpToQueue('departed')}
              aria-label={t('dashboard.departed')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-foreground/80 transition-colors hover:bg-accent"
            >
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight text-foreground tabular-nums">
            {data?.departedThisMonth ?? '—'}
          </p>
          <p className="mt-3 truncate text-xs text-muted-foreground">
            {t('dashboard.uninvoiced')}:{' '}
            <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
              {data?.uninvoiced ?? '—'}
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground/85">
              {t('dashboard.unpaid')}
            </span>
            <Link
              to="/invoices?status=sent"
              aria-label={t('dashboard.unpaid')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-foreground/80 transition-colors hover:bg-accent"
            >
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight text-amber-600 tabular-nums dark:text-amber-400">
            {data?.unpaidInvoices ?? '—'}
          </p>
          <p className="mt-3 truncate text-xs text-muted-foreground">
            {t('dashboard.draft')}:{' '}
            <span className="font-mono font-semibold text-foreground">
              {data?.draftInvoices ?? '—'}
            </span>
          </p>
        </div>
      </div>

      {/* Row 2: 12-Col Bento Grid */}
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        {/* Kiri (5 col): Grafik Batang Pill Pipeline */}
        <section className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-2xs lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">
              {isId ? 'Ringkasan Antrean Operasional' : 'Operational Queue Overview'}
            </h2>
            <Link
              to="/job-orders"
              className="text-xs font-medium text-gold-text hover:underline"
            >
              {isId ? 'Lihat Semua →' : 'View All →'}
            </Link>
          </div>
          <PipelinePillBarChart points={pipelinePoints} isId={isId} />
        </section>

        {/* Tengah (3 col): Rincian Status Keuangan & Antrean */}
        <section className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-2xs lg:col-span-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">
              {isId ? 'Fokus Tindak Lanjut' : 'Action Queue'}
            </h2>
            <Layers className="h-4 w-4 text-muted-foreground" />
          </div>

          <div className="flex-1 space-y-2.5">
            {queueHighlights.map((item, idx) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/40 px-3 py-2.5 transition-colors hover:bg-accent/50"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${QUEUE_TONES[idx % QUEUE_TONES.length]}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="truncate text-xs font-medium text-foreground">
                      {item.label}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold text-foreground tabular-nums">
                    {item.value ?? '—'}
                  </span>
                </Link>
              )
            })}
          </div>
        </section>

        {/* Kanan (4 col): Semi-Gauge + Live Operations Clock */}
        <div className="grid grid-cols-1 gap-4 lg:col-span-4">
          <BillingReadinessSemiGauge
            departedThisMonth={data?.departedThisMonth ?? 0}
            uninvoiced={data?.uninvoiced ?? 0}
            ongoing={data?.ongoing ?? 0}
            isId={isId}
          />
          <ServerClockWaveCard
            isId={isId}
            locale={locale}
            onRefresh={handleRefreshAll}
            isFetching={isFetching}
          />
        </div>
      </div>

      {/* Row 3: Full-Width Priority Job Orders Watchlist */}
      <section
        ref={watchlistRef}
        className="rounded-2xl border border-border bg-card p-5 shadow-2xs"
      >
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Ship className="h-4 w-4 text-gold-text" />
              {t('board.title')}
            </h2>
            <p className="text-xs text-muted-foreground">
              {isId
                ? 'Pantauan cepat job order aktif berdasarkan status kedatangan kapal.'
                : 'Quick operational watchlist of job orders by vessel call status.'}
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="inline-flex self-start overflow-x-auto rounded-full border border-border bg-muted/60 p-0.5 sm:self-auto">
              {(['ongoing', 'appointed', 'enquiry', 'departed'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setQueueTab(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    queueTab === tab
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t(`board.${tab}`)}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('common.search')}
                className="h-8.5 rounded-full bg-muted/40 pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        {jobsError && !jobsLoading ? (
          <QueryError onRetry={() => void refetchJobs()} />
        ) : (
          <ResponsiveTable<JobOrder>
            rows={queueRows}
            rowKey={(jo) => jo.id}
            onRowClick={(jo) => navigate(`/job-orders/${jo.id}`)}
            columns={columns}
            actions={actions}
            isLoading={jobsLoading}
            emptyText={t('board.noCalls')}
            emptyAction={
              <Badge variant="outline" className="rounded-full font-normal">
                <Link to={`/job-orders?status=${queueTab}`}>{t('nav.board')}</Link>
              </Badge>
            }
          />
        )}
      </section>
    </div>
  )
}
