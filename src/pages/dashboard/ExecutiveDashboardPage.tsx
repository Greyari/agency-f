import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Anchor, ReceiptText } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'

interface ProfitData {
  month: string
  currency: string
  profit: number
}

interface ExecStats {
  activePortCalls: number
  unpaidInvoices: number
  profitPerMonth: ProfitData[]
}

export default function ExecutiveDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['executive-dashboard'],
    queryFn: async () => (await api.get<ExecStats>('/dashboard/executive')).data,
  })

  const chartData = data?.profitPerMonth.reduce((acc, curr) => {
    const existing = acc.find((item) => item.month === curr.month)
    if (existing) {
      existing[curr.currency] = Number(curr.profit)
    } else {
      acc.push({ month: curr.month, [curr.currency]: Number(curr.profit) })
    }
    return acc
  }, [] as any[]) || []

  const currencies = Array.from(new Set(data?.profitPerMonth.map(p => p.currency) || []))
  const colors = ['#2563eb', '#16a34a', '#dc2626', '#eab308']

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Executive Dashboard</h1>
        <p className="text-sm text-muted-foreground">High-level financial and operational overview.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Port Calls</CardTitle>
            <Anchor className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data?.activePortCalls ?? '—'}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Unpaid Invoices</CardTitle>
            <ReceiptText className="size-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data?.unpaidInvoices ?? '—'}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profit Per Month</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-[400px]">
            {isLoading ? (
              <div className="flex h-full items-center justify-center">Loading chart...</div>
            ) : chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip />
                  {currencies.map((currency, index) => (
                    <Bar key={currency} dataKey={currency} fill={colors[index % colors.length]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-muted-foreground">No profit data available</div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
