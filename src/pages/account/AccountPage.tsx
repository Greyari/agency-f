import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { KeyRound } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useAuthStore } from '@/store/auth'
import type { AuthUser } from '@/types'
import ChangePasswordDialog from '@/components/ChangePasswordDialog'
import SessionsList from '@/components/SessionsList'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const NO_PREFERENCE = 'default'

/** The signed-in user's own account: contact details and language, password, and where they are signed in. */
export default function AccountPage() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)

  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [locale, setLocale] = useState<string>(user?.locale ?? NO_PREFERENCE)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [passwordOpen, setPasswordOpen] = useState(false)

  const save = useMutation({
    mutationFn: async () => (await api.put<AuthUser>('/auth/profile', {
      name,
      phone,
      locale: locale === NO_PREFERENCE ? null : locale,
    })).data,
    onSuccess: (me) => {
      setErrors({})
      setUser(me)
      if (me.locale) void i18n.changeLanguage(me.locale)
      toast.success(t('account.saved'))
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  if (!user) return null

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t('account.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('account.subtitle')}</p>
      </div>

      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">{t('account.profile')}</TabsTrigger>
          <TabsTrigger value="security">{t('account.security')}</TabsTrigger>
          <TabsTrigger value="sessions">{t('account.sessions')}</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="pt-4">
          <form className="grid max-w-lg gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="grid gap-2">
              <Label htmlFor="account-name">{t('common.name')} *</Label>
              <Input id="account-name" required aria-invalid={!!errors.name} value={name} onChange={(e) => setName(e.target.value)} />
              <FieldError message={errors.name} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="account-email">{t('auth.email')}</Label>
              <Input id="account-email" value={user.email} readOnly disabled />
              <p className="text-xs text-muted-foreground">{t('account.emailHint')}</p>
            </div>
            <div className="grid gap-2">
              <Label>{t('users.role')}</Label>
              <div><Badge variant="outline">{user.role}</Badge></div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="account-phone">{t('account.phone')}</Label>
              <Input id="account-phone" inputMode="tel" aria-invalid={!!errors.phone} value={phone} onChange={(e) => setPhone(e.target.value)} />
              <FieldError message={errors.phone} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="account-language">{t('account.language')}</Label>
              <Select value={locale} onValueChange={setLocale}>
                <SelectTrigger id="account-language"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PREFERENCE}>{t('account.languageDefault')}</SelectItem>
                  <SelectItem value="en">English</SelectItem>
                  <SelectItem value="id">Bahasa Indonesia</SelectItem>
                </SelectContent>
              </Select>
              <FieldError message={errors.locale} />
            </div>
            <div>
              <Button type="submit" disabled={save.isPending || !name.trim()}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </div>
          </form>
        </TabsContent>

        <TabsContent value="security" className="space-y-3 pt-4">
          <p className="text-sm text-muted-foreground">{t('auth.passwordRules')}</p>
          <Button variant="outline" onClick={() => setPasswordOpen(true)}>
            <KeyRound className="mr-2 size-4" /> {t('auth.changePassword')}
          </Button>
          <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
        </TabsContent>

        <TabsContent value="sessions" className="pt-4">
          <SessionsList />
        </TabsContent>
      </Tabs>
    </div>
  )
}
