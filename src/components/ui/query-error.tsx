import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"

/** What a list shows when its request failed — instead of the misleading "no records" empty state. */
function QueryError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div role="alert" data-slot="query-error" className="py-8 text-center">
      <p className="text-destructive">{t("common.loadError")}</p>
      <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
        {t("common.retry")}
      </Button>
    </div>
  )
}

export { QueryError }
