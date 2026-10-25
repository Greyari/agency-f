import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { KeyRound } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import { ROLES, roleLabelKey } from '@/lib/roles'
import type { AgencyUser } from '@/types'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

type Form = { name: string; email: string; role: string; password: string; isActive: boolean }
const emptyForm: Form = { name: '', email: '', role: 'Ops', password: '', isActive: true }

/** Create or edit one account. A password left empty on create is generated and shown once. */
export default function UserFormDialog({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (open: boolean) => void; editing: AgencyUser | null }) {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const [form, setForm] = useState<Form>(emptyForm)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null)
  // Re-seed the form each time the dialog opens (derive state from the `open` transition; no effect needed).
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setForm(editing
        ? { name: editing.name, email: editing.email, role: editing.role, password: '', isActive: editing.is_active }
        : emptyForm)
      setErrors({})
      setGeneratedPassword(null)
    }
  }

  // Once the one-time generated password is on screen the form is already saved.
  const dirty = useDirty(open && !generatedPassword, form)

  const save = useMutation({
    mutationFn: async () => {
      if (editing) {
        return (await api.put(`/users/${editing.id}`, {
          name: form.name, email: form.email, role: form.role, isActive: form.isActive,
          ...(form.password ? { password: form.password } : {}),
        })).data
      }
      return (await api.post('/users', {
        name: form.name, email: form.email, role: form.role,
        ...(form.password ? { password: form.password } : {}),
      })).data
    },
    onSuccess: (data: { generatedPassword?: string | null }) => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['users'] })
      if (data?.generatedPassword) setGeneratedPassword(data.generatedPassword)
      else onOpenChange(false)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  return (
    <Dialog open={open} dirty={dirty} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? t('users.editUser') : t('users.addUser')}</DialogTitle>
        </DialogHeader>
        {generatedPassword ? (
          <div className="space-y-4">
            <Alert>
              <KeyRound className="size-4" />
              <AlertTitle>{t('users.generatedPassword')}</AlertTitle>
              <AlertDescription>
                <code data-testid="generated-password" className="mt-1 block rounded bg-muted px-2 py-1 font-mono text-sm">{generatedPassword}</code>
                <span className="mt-2 block text-xs">{t('users.temporaryHelp')}</span>
              </AlertDescription>
            </Alert>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>{t('common.close')}</Button>
            </DialogFooter>
          </div>
        ) : (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="grid gap-2">
              <Label htmlFor="user-name">{t('common.name')} *</Label>
              <Input id="user-name" required aria-invalid={!!errors.name} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              <FieldError message={errors.name} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="user-email">{t('auth.email')} *</Label>
              <Input id="user-email" type="email" required aria-invalid={!!errors.email} value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              <FieldError message={errors.email} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="user-role">{t('users.role')} *</Label>
              <Select value={form.role} onValueChange={(v) => setForm((f) => ({ ...f, role: v }))}>
                <SelectTrigger id="user-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => <SelectItem key={r} value={r}>{t(roleLabelKey[r])}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldError message={errors.role} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="user-password">{t('users.password')}</Label>
              <Input id="user-password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} placeholder={t('users.passwordHint')} value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
              <FieldError message={errors.password} />
              <p className="text-xs text-muted-foreground">{t('users.temporaryHelp')}</p>
            </div>
            {editing && (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={form.isActive} onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
                {t('common.active')}
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
