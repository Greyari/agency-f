import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '@/api/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Anchor, ReceiptText } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { formatMoney } from '@/lib/format'
import { useCan } from '@/store/auth'

const CURRENCY_ORDER = ['IDR', 'USD', 'SGD']
const CURRENCY_COLOR: Record<string, string> = { IDR: '#dc2626', USD: '#2563eb', SGD: '#16a34a' }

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

export default function ExecutiveDashboardPage() {
  const { t } = useTranslation()
  const canSeeCost = useCan('costs.view')
  const { data, isLoading } = useQuery({
    queryKey: ['executive-dashboard'],
    queryFn: async () => (await api.get<ExecStats>('/dashboard/executive')).data,
  })

  // One chart per currency: USD, SGD and IDR differ by orders of magnitude, so a shared
  // Y axis flattens the smaller ones to nothing. Currencies are never summed together.
  const byCurrency = new Map<string, { month: string; profit: number }[]>()
  for (const row of data?.profitPerMonth ?? []) {
    const rows = byCurrency.get(row.currency) ?? []
    rows.push({ month: row.month, profit: Number(row.profit) })
    byCurrency.set(row.currency, rows)
  }
  const charts = CURRENCY_ORDER.filter((c) => byCurrency.has(c)).map((c) => ({ currency: c, rows: byCurrency.get(c)! }))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('executive.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('executive.subtitle')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('executive.activeJobOrders')}</CardTitle>
            <Anchor className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data?.activeJobOrders ?? '—'}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('executive.unpaidInvoices')}</CardTitle>
            <ReceiptText className="size-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data?.unpaidInvoices ?? '—'}</div>
          </CardContent>
        </Card>
      </div>

      {canSeeCost && isLoading && (
        <Card>
          <CardContent className="flex h-[300px] items-center justify-center">{t('common.loading')}</CardContent>
        </Card>
      )}
      {canSeeCost && !isLoading && charts.length === 0 && (
        <Card>
          <CardContent className="flex h-[300px] items-center justify-center text-muted-foreground">{t('executive.noProfit')}</CardContent>
        </Card>
      )}
      {canSeeCost && charts.map(({ currency, rows }) => (
        <Card key={currency}>
          <CardHeader>
            <CardTitle>{t('executive.profitPerMonth', { currency })}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="month" />
                  {/* Wide enough for IDR amounts in the hundreds of millions. */}
                  <YAxis width={110} tickFormatter={(v: number) => v.toLocaleString()} />
                  <Tooltip formatter={(v) => formatMoney(currency, Number(v))} />
                  <Bar dataKey="profit" name={currency} fill={CURRENCY_COLOR[currency] ?? '#2563eb'} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
