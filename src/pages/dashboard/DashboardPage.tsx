import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '@/api/client'
import { useAuthStore } from '@/store/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Inbox, Anchor, Ship, ReceiptText, FileClock, FileWarning } from 'lucide-react'
import { Link } from 'react-router-dom'

interface Stats {
  enquiries: number
  ongoing: number
  departedThisMonth: number
  uninvoiced: number
  unpaidInvoices: number
  draftInvoices: number
}

export default function DashboardPage() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)

  const { data } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => (await api.get<Stats>('/dashboard')).data,
  })

  const cards = [
    { label: t('dashboard.enquiries'), icon: Inbox, value: data?.enquiries, to: '/job-orders?status=enquiry' },
    { label: t('dashboard.ongoing'), icon: Anchor, value: data?.ongoing, to: '/job-orders?status=ongoing' },
    { label: t('dashboard.departed'), icon: Ship, value: data?.departedThisMonth, to: '/job-orders?status=departed' },
    { label: t('dashboard.uninvoiced'), icon: FileWarning, value: data?.uninvoiced, to: '/job-orders?status=departed', warn: true },
    { label: t('dashboard.unpaid'), icon: ReceiptText, value: data?.unpaidInvoices, to: '/invoices?status=sent', warn: true },
    { label: t('dashboard.draft'), icon: FileClock, value: data?.draftInvoices, to: '/invoices?status=draft' },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('dashboard.welcome', { name: user?.name })}</h1>
        <p className="text-sm text-muted-foreground">{t('dashboard.intro')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {cards.map((c) => (
          <Link key={c.label} to={c.to}>
            <Card className="transition-colors hover:bg-accent/50">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{c.label}</CardTitle>
                <c.icon className={`size-4 ${c.warn ? 'text-amber-600' : 'text-muted-foreground'}`} />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{c.value ?? '—'}</div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
