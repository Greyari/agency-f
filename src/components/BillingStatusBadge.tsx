import { useTranslation } from 'react-i18next'
import { billingStatusVariant } from '@/lib/invoices'
import type { BillingStatus } from '@/types'
import { Badge } from '@/components/ui/badge'

/** How far a job order is billed: nothing yet, partly, all of it, or all of it paid. One badge for the board, the detail page and the card. */
export default function BillingStatusBadge({ status }: { status?: BillingStatus }) {
  const { t } = useTranslation()
  if (!status) return <span className="text-xs text-muted-foreground">—</span>
  return (
    <Badge
      variant={billingStatusVariant[status]}
      // Fully billed and fully paid are different news for Finance: paid is green.
      className={status === 'paid' ? 'border-transparent bg-success text-success-foreground' : undefined}
      data-testid="billing-status"
    >
      {t(`billing.status.${status}`)}
    </Badge>
  )
}
