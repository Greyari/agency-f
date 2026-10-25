import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

const empty = { currentPassword: '', newPassword: '', confirmPassword: '' }

/**
 * POST /auth/change-password for the signed-in user. The API keeps this session and
 * revokes every other one, so nothing here needs to log out.
 */
export default function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const [form, setForm] = useState(empty)
  const dirty = useDirty(open, form)

  const close = (next: boolean) => {
    if (!next) setForm(empty)
    onOpenChange(next)
  }

  const save = useMutation({
    mutationFn: () => api.post('/auth/change-password', {
      currentPassword: form.currentPassword,
      newPassword: form.newPassword,
    }),
    onSuccess: () => { toast.success(t('auth.passwordChanged')); close(false) },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const mismatch = form.confirmPassword !== '' && form.newPassword !== form.confirmPassword

  return (
    <Dialog open={open} onOpenChange={close} dirty={dirty}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('auth.changePassword')}</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <div className="grid gap-2">
            <Label htmlFor="current-password">{t('auth.currentPassword')}</Label>
            <Input id="current-password" type="password" autoComplete="current-password" required
              value={form.currentPassword} onChange={(e) => setForm((f) => ({ ...f, currentPassword: e.target.value }))} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="new-password">{t('auth.newPassword')}</Label>
            <Input id="new-password" type="password" autoComplete="new-password" required
              value={form.newPassword} onChange={(e) => setForm((f) => ({ ...f, newPassword: e.target.value }))} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="confirm-password">{t('auth.confirmPassword')}</Label>
            <Input id="confirm-password" type="password" autoComplete="new-password" required
              aria-invalid={mismatch}
              value={form.confirmPassword} onChange={(e) => setForm((f) => ({ ...f, confirmPassword: e.target.value }))} />
            {mismatch && <p className="text-sm text-destructive">{t('auth.passwordMismatch')}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={save.isPending || mismatch || !form.currentPassword || !form.newPassword}>
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
