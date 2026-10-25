import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Shown when a signed-in user opens a page their role may not use (typing the URL, an old bookmark). */
export default function ForbiddenPage() {
  const { t } = useTranslation()
  return (
    <div role="alert" data-testid="forbidden-page" className="mx-auto flex max-w-md flex-col items-center gap-3 py-20 text-center">
      <ShieldAlert className="size-12 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-semibold">{t('forbidden.title')}</h1>
      <p className="text-muted-foreground">{t('forbidden.body')}</p>
      <Button asChild><Link to="/dashboard">{t('forbidden.back')}</Link></Button>
    </div>
  )
}
