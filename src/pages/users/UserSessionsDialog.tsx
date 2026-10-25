import { useTranslation } from 'react-i18next'
import SessionsList from '@/components/SessionsList'
import type { AgencyUser } from '@/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** An administrator's view of where one account is signed in, with the power to end any of it. */
export default function UserSessionsDialog({ user, onClose }: { user: AgencyUser | null; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" data-testid="user-sessions-dialog">
        <DialogHeader>
          <DialogTitle>{t('sessions.userTitle', { name: user?.name ?? '' })}</DialogTitle>
          <DialogDescription>{user?.email}</DialogDescription>
        </DialogHeader>
        {user && <SessionsList userId={user.id} />}
        <DialogFooter><Button variant="outline" onClick={onClose}>{t('common.close')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
