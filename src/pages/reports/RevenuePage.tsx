import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '@/api/client'
import { formatCurrencyAmount } from '@/lib/format'
import { useCan } from '@/store/auth'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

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
  /** The flag, not the name, marks the discount row: a real category could be called Discount. */
  is_discount: boolean
  currency: string
  total_amount: string
  /** Both absent (not null) without costs.view. */
  total_cost?: string
  profit?: string
}

export default function RevenuePage() {
  const { t } = useTranslation()
  const canSeeCost = useCan('costs.view')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const { data } = useQuery({
    queryKey: ['revenue', { from, to }],
    queryFn: async () => (await api.get<{ byCurrency: CurrencyRow[]; byClient: ClientRow[] }>('/reports/revenue', {
      params: { from: from || undefined, to: to || undefined },
    })).data,
  })

  const { data: profitData } = useQuery({
    queryKey: ['profit', { from, to }],
    queryFn: async () => (await api.get<{ data: ProfitRow[] }>('/reports/profit', {
      params: { from: from || undefined, to: to || undefined },
    })).data,
  })

  const byCurrency = data?.byCurrency ?? []
  const byClient = data?.byClient ?? []
  const byCategory = profitData?.data ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('reports.revenueTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('reports.revenueSubtitle')}</p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <Label className="text-xs">{t('reports.from')}</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">{t('reports.to')}</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {byCurrency.map((c) => (
          <Card key={c.currency}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">{c.currency} · {t('reports.invoiceCount')}: {c.invoices}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">{t('reports.invoiced')}</span><span className="font-medium">{formatCurrencyAmount(c.currency, c.invoiced)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">{t('reports.outstanding')}</span><span className="font-medium text-amber-600">{formatCurrencyAmount(c.currency, c.outstanding)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">{t('reports.paid')}</span><span className="font-medium text-success">{formatCurrencyAmount(c.currency, c.paid)}</span></div>
            </CardContent>
          </Card>
        ))}
        {byCurrency.length === 0 && <p className="text-sm text-muted-foreground">{t('common.noData')}</p>}
      </div>

      <div>
        <h2 className="mb-2 text-lg font-semibold">{t('reports.byClient')}</h2>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('reports.client')}</TableHead>
                <TableHead>{t('invoices.currency')}</TableHead>
                <TableHead className="text-right">{t('reports.invoiced')}</TableHead>
                <TableHead className="text-right">{t('reports.outstanding')}</TableHead>
                <TableHead className="text-right">{t('reports.paid')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byClient.length === 0 && (
                <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">{t('common.noData')}</TableCell></TableRow>
              )}
              {byClient.map((r, i) => (
                <TableRow key={`${r.client}-${r.currency}-${i}`}>
                  <TableCell className="font-medium">{r.client}</TableCell>
                  <TableCell>{r.currency}</TableCell>
                  <TableCell className="text-right">{formatCurrencyAmount(r.currency, r.invoiced)}</TableCell>
                  <TableCell className="text-right text-amber-600">{formatCurrencyAmount(r.currency, r.outstanding)}</TableCell>
                  <TableCell className="text-right text-success">{formatCurrencyAmount(r.currency, r.paid)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div>
        <h2 className="mb-2 text-lg font-semibold">{t('reports.profitTitle')}</h2>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('reports.category')}</TableHead>
                <TableHead>{t('reports.currency')}</TableHead>
                <TableHead className="text-right">{t('reports.totalAmount')}</TableHead>
                {canSeeCost && <TableHead className="text-right">{t('reports.totalCost')}</TableHead>}
                {canSeeCost && <TableHead className="text-right">{t('reports.profit')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {byCategory.length === 0 && (
                <TableRow><TableCell colSpan={canSeeCost ? 5 : 3} className="py-8 text-center text-muted-foreground">{t('common.noData')}</TableCell></TableRow>
              )}
              {byCategory.map((r, i) => (
                <TableRow key={`${r.is_discount ? 'discount' : r.category}-${r.currency}-${i}`} data-testid="profit-row">
                  <TableCell className="font-medium">{r.is_discount ? t('reports.discount') : r.category}</TableCell>
                  <TableCell>{r.currency}</TableCell>
                  <TableCell className="text-right">{formatCurrencyAmount(r.currency, r.total_amount)}</TableCell>
                  {canSeeCost && <TableCell className="text-right text-destructive">{r.total_cost === undefined ? '—' : formatCurrencyAmount(r.currency, r.total_cost)}</TableCell>}
                  {canSeeCost && <TableCell className="text-right text-success font-semibold">{r.profit === undefined ? '—' : formatCurrencyAmount(r.currency, r.profit)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  )
}
